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
  const { submission } = input
  const title = (input.edits?.title ?? submission.title).trim()
  const excerpt = (input.edits?.excerpt ?? submission.excerpt ?? "").trim()
  const content = sanitizeContributorMarkdown(
    input.edits?.contentMd ?? submission.content_md,
    allowedImageHosts(),
  )
  const category = (input.edits?.category ?? submission.category ?? "").trim()
  const tags = input.edits?.tags ?? submission.tags ?? []
  // A contributor's manual read time survives approval; otherwise words / 200.
  const readTime = resolveReadTime(countWords(content), submission.read_time_override ?? null)
  const author = input.contributorDisplayName
  const note = input.edits?.editorNote ?? submission.editor_note
  const edited =
    title !== submission.title ||
    excerpt !== (submission.excerpt ?? "") ||
    content !== submission.content_md ||
    category !== (submission.category ?? "")

  if (submission.post_id) {
    // EDIT of a live post: update in place, keep the slug.
    const rows = (await sql`
      WITH target AS (
        SELECT id, post_id
          FROM contributor_submissions
         WHERE id = ${submission.id}
           AND contributor_id = ${submission.contributor_id}
           AND post_id IS NOT NULL
           AND status IN ('submitted', 'changes_requested', 'unpublished')
         FOR UPDATE
      ), updated_post AS (
        UPDATE posts p
           SET title = ${title},
               excerpt = ${excerpt},
               content = ${content},
               cover_image = ${submission.cover_image},
               category = ${category},
               author = ${author},
               tags = ${tags},
               read_time = ${readTime},
               contributor_id = ${submission.contributor_id},
               submission_id = ${submission.id}
          FROM target t
         WHERE p.id = t.post_id
           AND p.contributor_id = ${submission.contributor_id}
        RETURNING p.id, p.slug
      ), updated_submission AS (
        UPDATE contributor_submissions s
           SET status = 'approved',
               title = ${title},
               excerpt = ${excerpt},
               content_md = ${content},
               category = ${category},
               tags = ${tags},
               editor_note = ${note},
               reviewed_at = now(),
               reviewed_by = ${input.adminEmail},
               version = s.version + 1
          FROM updated_post
         WHERE s.id = ${submission.id}
        RETURNING s.id
      ), event AS (
        INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
        SELECT ${submission.id}, 'admin', ${input.adminEmail}, 'approved',
               jsonb_build_object('post_id', (SELECT id FROM updated_post),
                                  'slug', (SELECT slug FROM updated_post),
                                  'edited_by_editor', ${edited}::boolean)
         WHERE EXISTS (SELECT 1 FROM updated_submission)
      )
      SELECT id AS post_id, slug FROM updated_post
    `) as unknown as { post_id: number; slug: string }[]

    const row = rows[0]
    if (!row) return { ok: false, reason: "not_reviewable" }
    await publishMentions(row.post_id, submission.content_json, input)
    return { ok: true, postId: row.post_id, slug: row.slug, submissionId: submission.id }
  }

  const slug = await uniquePostSlug(submission.slug || title)
  if (!slug) return { ok: false, reason: "slug_failed" }

  const rows = (await sql`
    WITH target AS (
      SELECT id
        FROM contributor_submissions
       WHERE id = ${submission.id}
         AND contributor_id = ${submission.contributor_id}
         AND post_id IS NULL
         AND status IN ('submitted', 'changes_requested', 'unpublished')
       FOR UPDATE
    ), new_post AS (
      INSERT INTO posts
        (slug, title, excerpt, content, cover_image, category, author, tags,
         featured, trending, read_time, contributor_id, submission_id, published_at)
      SELECT ${slug}, ${title}, ${excerpt}, ${content}, ${submission.cover_image},
             ${category}, ${author}, ${tags}, false, false, ${readTime},
             ${submission.contributor_id}, ${submission.id}, now()
        FROM target
      RETURNING id, slug
    ), updated_submission AS (
      UPDATE contributor_submissions s
         SET status = 'approved',
             post_id = (SELECT id FROM new_post),
             title = ${title},
             excerpt = ${excerpt},
             content_md = ${content},
             category = ${category},
             tags = ${tags},
             editor_note = ${note},
             reviewed_at = now(),
             reviewed_by = ${input.adminEmail},
             version = s.version + 1
        FROM new_post
       WHERE s.id = ${submission.id}
      RETURNING s.id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT ${submission.id}, 'admin', ${input.adminEmail}, 'approved',
             jsonb_build_object('post_id', (SELECT id FROM new_post),
                                'slug', (SELECT slug FROM new_post),
                                'edited_by_editor', ${edited}::boolean)
       WHERE EXISTS (SELECT 1 FROM updated_submission)
    )
    SELECT id AS post_id, slug FROM new_post
  `) as unknown as { post_id: number; slug: string }[]

  const row = rows[0]
  if (!row) return { ok: false, reason: "not_reviewable" }
  await publishMentions(row.post_id, submission.content_json, input)
  return { ok: true, postId: row.post_id, slug: row.slug, submissionId: submission.id }
}

/**
 * Recomputes the mention graph for a just-published post, from the stored
 * document (never from anything the client sent), and revalidates the entity
 * pages it affects.
 */
async function publishMentions(
  postId: number,
  doc: unknown,
  input: { contributorDisplayName?: string },
): Promise<void> {
  void input
  if (!doc) {
    await syncMentions("post", postId, []).catch((error) => logOnce("mentions", error))
    return
  }
  const check = await checkMentions(doc)
  await syncMentions("post", postId, check.mentions).catch((error) => logOnce("mentions", error))
  for (const id of check.mentions.map((mention) => mention.entityId)) {
    const entity = await getEntityById(id)
    if (entity) for (const path of entityPaths(entity)) revalidatePath(path)
  }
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
