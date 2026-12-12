/**
 * The publisher: an approved piece whose time has come.
 *
 * Prompt 54 Part 4.4. `approveAndPublish` is the human path and only accepts a
 * submission a person is reviewing. This is the clock's path: one submission,
 * already approved and scheduled, whose `scheduled_for` has passed.
 *
 * Same atomicity rule as publish.ts: one statement, data-modifying CTEs, so the
 * post write, the status change and the audit row cannot half-happen. The guard
 * CTE means a submission that was archived, unpublished or rescheduled between
 * the sweep and the write simply produces no post.
 */
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { checkMentions, syncMentions } from "@/lib/studio/mentions"
import { pickUniqueSlug, slugifyTitle } from "@/lib/news/slug"
import { sanitizeContributorMarkdown } from "./markdown"
import { allowedImageHosts } from "./images"

export type ScheduledPublishOutcome =
  | { ok: true; postId: number; slug: string }
  | { ok: false; reason: "not_due" | "not_found" | "slug_failed" }

async function uniquePostSlug(base: string): Promise<string> {
  const root = slugifyTitle(base) || `contributor-${Date.now().toString(36)}`
  const rows = (await sql`
    SELECT slug FROM posts WHERE slug = ${root}::text OR slug LIKE ${`${root}-%`}::text
  `) as unknown as { slug: string }[]
  return pickUniqueSlug(root, rows.map((row) => row.slug))
}

export async function publishScheduledSubmission(
  submissionId: number,
  options: { now?: Date } = {},
): Promise<ScheduledPublishOutcome> {
  const now = options.now ?? new Date()

  const found = (await sql`
    SELECT s.id, s.title, s.slug, s.content_json
      FROM contributor_submissions s
     WHERE s.id = ${submissionId}::int
       AND s.status = 'scheduled'
       AND s.scheduled_for IS NOT NULL
       AND s.scheduled_for <= ${now}::timestamptz
     LIMIT 1
  `) as unknown as { id: number; title: string; slug: string | null; content_json: unknown }[]

  const submission = found[0]
  if (!submission) return { ok: false, reason: "not_due" }

  const slug = await uniquePostSlug(submission.slug || submission.title)
  if (!slug) return { ok: false, reason: "slug_failed" }

  const rows = (await sql`
    WITH target AS (
      SELECT id
        FROM contributor_submissions
       WHERE id = ${submissionId}::int
         AND status = 'scheduled'
         AND scheduled_for IS NOT NULL
         AND scheduled_for <= ${now}::timestamptz
       FOR UPDATE
    ), new_post AS (
      INSERT INTO posts
        (slug, title, excerpt, content, cover_image, category, author, tags,
         featured, trending, read_time, contributor_id, submission_id, published_at)
      SELECT ${slug}::text,
             s.title,
             COALESCE(s.excerpt, '')::text,
             COALESCE(s.content_md, '')::text,
             s.cover_image,
             COALESCE(s.category, 'News')::text,
             COALESCE(c.display_name, 'OtakuNaija Staff')::text,
             s.tags,
             false,
             false,
             COALESCE(s.read_time_override, 3)::int,
             s.contributor_id,
             s.id,
             -- The publication time is the moment the publisher ran, not the
             -- time it was scheduled for: a sweep that is late must not make the
             -- article look older than the readers who saw it appear.
             ${now}::timestamptz
        FROM contributor_submissions s
        JOIN target t ON t.id = s.id
        LEFT JOIN contributors c ON c.id = s.contributor_id
      RETURNING id, slug
    ), updated_submission AS (
      UPDATE contributor_submissions s
         SET status = 'published',
             post_id = (SELECT id FROM new_post),
             scheduled_for = NULL,
             version = s.version + 1
        FROM new_post
       WHERE s.id = ${submissionId}::int
      RETURNING s.id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT ${submissionId}::int, 'system', 'publish-due', 'published',
             jsonb_build_object('post_id', (SELECT id FROM new_post),
                                'slug', (SELECT slug FROM new_post),
                                'scheduled', true)
       WHERE EXISTS (SELECT 1 FROM updated_submission)
    ), audit AS (
      INSERT INTO workflow_transitions (submission_id, from_status, to_status, actor_type, actor_name, note)
      SELECT ${submissionId}::int, 'scheduled', 'published', 'system', 'publish-due',
             'Published by the schedule.'
       WHERE EXISTS (SELECT 1 FROM updated_submission)
    )
    SELECT id AS post_id, slug FROM new_post
  `) as unknown as { post_id: number; slug: string }[]

  const row = rows[0]
  if (!row) return { ok: false, reason: "not_due" }

  const doc = submission.content_json ?? null
  if (doc) {
    const check = await checkMentions(doc)
    await syncMentions("post", row.post_id, check.mentions).catch((error) => logOnce("mentions", error))
  } else {
    await syncMentions("post", row.post_id, []).catch((error) => logOnce("mentions", error))
  }

  void sanitizeContributorMarkdown
  void allowedImageHosts
  // Revalidation belongs to the caller: this function also runs from the cron
  // route and from tests, where there is no request store to revalidate.
  return { ok: true, postId: row.post_id, slug: row.slug }
}
