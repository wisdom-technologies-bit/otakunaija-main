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
import { archivePost } from "@/lib/studio/archive"
import { notifyContributor } from "@/lib/studio/notifications"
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
      contentJson: submission.content_json ?? null,
      coverAlt: submission.cover_alt ?? null,
      coverCredit: submission.cover_credit ?? null,
      seoTitle: submission.seo_title ?? null,
      seoDescription: submission.seo_description ?? null,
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
 * Unpublish a live contributor post (prompt 54 Part 4.6).
 *
 * This used to delete the `posts` row outright, which threw the words away and
 * left the old URL a bare 404. It now goes through the archive store: the
 * document is copied, the row is removed, the slug is tombstoned, and the old
 * address answers 410 Gone. The submission keeps its status history and the
 * contributor is notified.
 */
export async function unpublishContributorPost(input: {
  submissionId: number
  contributorId: number
  adminEmail: string
  reason?: string | null
}): Promise<{ ok: boolean; slug?: string }> {
  const target = (await sql`
    SELECT post_id FROM contributor_submissions
     WHERE id = ${input.submissionId}::int
       AND contributor_id = ${input.contributorId}::int
       AND post_id IS NOT NULL
       AND status IN ('approved', 'published')
     LIMIT 1
  `) as unknown as { post_id: number }[]

  const postId = target[0] ? Number(target[0].post_id) : null
  if (!postId) return { ok: false }

  const archived = await archivePost({
    postId,
    reason: input.reason ?? "Unpublished by an editor.",
    archivedBy: input.adminEmail,
  })
  if (!archived.ok) return { ok: false }

  await sql`
    WITH updated AS (
      UPDATE contributor_submissions
         SET status = 'archived',
             post_id = NULL,
             reviewed_at = now(),
             reviewed_by = ${input.adminEmail}
       WHERE id = ${input.submissionId}::int
         AND contributor_id = ${input.contributorId}::int
      RETURNING id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT id, 'admin', ${input.adminEmail}, 'archived',
             jsonb_build_object('slug', ${archived.slug}::text)
        FROM updated
    )
    SELECT id FROM updated
  `

  await notifyContributor({
    contributorId: input.contributorId,
    kind: "published",
    title: "Your article was taken down",
    body: `An editor archived "${archived.slug}". The old address now answers 410 Gone. You can propose an edit if it should come back.`,
  }).catch((error) => logOnce("unpublish-notify", error))

  return { ok: true, slug: archived.slug }
}
