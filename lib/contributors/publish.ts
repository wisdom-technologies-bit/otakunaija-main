/**
 * Review outcomes: approve and publish, request changes, reject, unpublish.
 *
 * ATOMICITY. Neon's HTTP driver runs one statement per request, so each outcome
 * is a SINGLE SQL statement: the post write, the submission update and the audit
 * event are data-modifying CTEs in one statement, which Postgres runs as one
 * transaction. If the submission is not in a reviewable state the guard CTE
 * returns no rows and the post insert never happens.
 *
 * PUBLISHING NEVER REUSES `posts.status`: a contributor post becomes public by
 * existing in `posts`, exactly like every other post. Unpublishing therefore
 * uses the site's existing removal mechanism (delete the row) and keeps the
 * submission so it can be published again.
 */

import { sql } from "@/lib/db"
import { checkMentions, syncMentions, mentionedEntityIds } from "@/lib/studio/mentions"
import { logOnce } from "@/lib/log-once"
import { getEntityById, entityPaths } from "@/lib/entities/queries"
import { revalidatePath } from "next/cache"
import { resolveReadTime, countWords } from "@/lib/studio/read-time"
import { pickUniqueSlug, slugifyTitle } from "@/lib/news/slug"
import { sanitizeContributorMarkdown } from "./markdown"
import { publishDocument } from "@/lib/studio/publish-document"
import { dispatchPostEvent } from "@/lib/studio/webhooks"
import { allowedImageHosts } from "./images"
import type { SubmissionRow } from "./repo"

export type PublishOutcome =
  | { ok: true; postId: number; slug: string; submissionId: number }
  | { ok: false; reason: "not_reviewable" | "not_found" | "slug_failed" }

async function uniquePostSlug(base: string): Promise<string> {
  const root = slugifyTitle(base) || `contributor-${Date.now().toString(36)}`
  const rows = (await sql`
    SELECT slug FROM posts WHERE slug = ${root}::text OR slug LIKE ${`${root}-%`}::text
  `) as unknown as { slug: string }[]
  return pickUniqueSlug(root, rows.map((row) => row.slug))
}

export type PublishInput = {
  submission: SubmissionRow
  contributorDisplayName: string
  adminEmail: string
  /** Small edits an editor made in the review screen. */
  edits?: {
    title?: string
    excerpt?: string
    contentMd?: string
    category?: string
    tags?: string[]
    editorNote?: string
  }
}

export async function approveAndPublish(input: PublishInput): Promise<PublishOutcome> {
  const { submission, contributorDisplayName, adminEmail } = input
  const edits = input.edits ?? {}
  const title = (edits.title ?? submission.title ?? "Untitled").trim() || "Untitled"
  const excerpt = edits.excerpt ?? submission.excerpt ?? ""
  const content = edits.contentMd ?? submission.content_md ?? ""
  const category = edits.category ?? submission.category ?? "News"
  const tags = edits.tags ?? submission.tags ?? []
  // The contributor's own read time wins when they set one; it is part of what
  // they wrote, not a detail for the publisher to recompute.
  const readTime = submission.read_time_override ?? resolveReadTime(countWords(content))

  // Part 4.4: the write itself belongs to publishDocument, the only function
  // allowed to touch `posts`. This keeps the review screen and the clock on the
  // same guard, the same audit row and the same idempotency.
  const result = await publishDocument({
    submissionId: submission.id,
    fromStatuses: ["submitted", "changes_requested", "unpublished", "approved"],
    values: {
      slugBase: submission.slug || title,
      title,
      excerpt,
      content,
      category,
      tags,
      author: contributorDisplayName || "OtakuNaija Staff",
      readTime,
      editorNote: edits.editorNote ?? submission.editor_note ?? null,
    },
    actorType: "admin",
    actorName: adminEmail,
    resultStatus: "approved",
    eventAction: "approved",
    editedByEditor: Boolean(edits.title || edits.excerpt || edits.contentMd || edits.category),
  })

  if (!result.ok) {
    return { ok: false, reason: result.reason === "slug_failed" ? "slug_failed" : "not_reviewable" }
  }

  // Mentions are synced after the commit, never inside it: a slow entity lookup
  // must not hold the row lock that the publish just took.
  const doc = submission.content_json ?? null
  if (doc) {
    const check = await checkMentions(doc)
    await syncMentions("post", result.postId, check.mentions).catch((error) => logOnce("mentions", error))
  } else {
    await syncMentions("post", result.postId, []).catch((error) => logOnce("mentions", error))
  }
  void dispatchPostEvent({
    event: "post.published",
    postId: result.postId,
    slug: result.slug,
    title,
    url: `${(process.env.NEXT_PUBLIC_SITE_URL ?? "https://otakunaija.name.ng").replace(/\/$/, "")}/blog/${result.slug}`,
    occurredAt: new Date().toISOString(),
  })
  return { ok: true, postId: result.postId, slug: result.slug, submissionId: submission.id }
}

export async function requestChanges(input: {
  submissionId: number
  contributorId: number
  adminEmail: string
  note: string
}): Promise<boolean> {
  const rows = (await sql`
    WITH updated AS (
      UPDATE contributor_submissions
         SET status = 'changes_requested',
             editor_note = ${input.note},
             reviewed_at = now(),
             reviewed_by = ${input.adminEmail}
       WHERE id = ${input.submissionId}
         AND contributor_id = ${input.contributorId}
         AND status = 'submitted'
      RETURNING id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT id, 'admin', ${input.adminEmail}, 'changes_requested', jsonb_build_object('note', ${input.note}::text)
        FROM updated
    )
    SELECT id FROM updated
  `) as unknown as { id: number }[]
  return rows.length > 0
}

export async function rejectSubmission(input: {
  submissionId: number
  contributorId: number
  adminEmail: string
  reason: string
}): Promise<boolean> {
  const rows = (await sql`
    WITH updated AS (
      UPDATE contributor_submissions
         SET status = 'rejected',
             editor_note = ${input.reason},
             reviewed_at = now(),
             reviewed_by = ${input.adminEmail}
       WHERE id = ${input.submissionId}
         AND contributor_id = ${input.contributorId}
         AND status = 'submitted'
      RETURNING id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT id, 'admin', ${input.adminEmail}, 'rejected', jsonb_build_object('reason', ${input.reason}::text)
        FROM updated
    )
    SELECT id FROM updated
  `) as unknown as { id: number }[]
  return rows.length > 0
}

/**
 * Unpublish a live contributor post.
 *
 * Uses the mechanism the site already has for removing a post: the row is
 * deleted. The submission is kept (status 'unpublished') so the article can be
 * published again, and its content is untouched.
 */
export async function unpublishContributorPost(input: {
  submissionId: number
  contributorId: number
  adminEmail: string
}): Promise<{ ok: boolean; slug?: string }> {
  const rows = (await sql`
    WITH target AS (
      SELECT id, post_id
        FROM contributor_submissions
       WHERE id = ${input.submissionId}
         AND contributor_id = ${input.contributorId}
         AND post_id IS NOT NULL
         AND status = 'approved'
    ), removed AS (
      DELETE FROM posts p
       USING target t
       WHERE p.id = t.post_id
         AND p.contributor_id = ${input.contributorId}
      RETURNING p.id, p.slug
    ), updated AS (
      UPDATE contributor_submissions s
         SET status = 'unpublished',
             post_id = NULL,
             reviewed_at = now(),
             reviewed_by = ${input.adminEmail}
        FROM removed
       WHERE s.id = ${input.submissionId}
      RETURNING s.id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT ${input.submissionId}, 'admin', ${input.adminEmail}, 'unpublished',
             jsonb_build_object('post_id', (SELECT id FROM removed), 'slug', (SELECT slug FROM removed))
       WHERE EXISTS (SELECT 1 FROM updated)
    )
    SELECT slug, id FROM removed
  `) as unknown as { slug: string; id: number }[]

  if (rows.length === 0) return { ok: false }

  // The post row is gone, so its mentions must go too: entity pages and the
  // related module read entity_mentions, and a stale row would keep listing an
  // article that no longer exists.
  const postId = Number(rows[0].id)
  const affected = await sql`
    SELECT DISTINCT entity_id FROM entity_mentions WHERE source_type = 'post' AND source_id = ${postId}
  ` as unknown as { entity_id: number }[]
  await syncMentions("post", postId, []).catch((error) => logOnce("mentions", error))
  for (const row of affected) {
    const entity = await getEntityById(Number(row.entity_id))
    if (entity) for (const path of entityPaths(entity)) revalidatePath(path)
  }

  return { ok: true, slug: rows[0].slug }
}
