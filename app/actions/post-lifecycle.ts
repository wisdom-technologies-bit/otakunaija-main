"use server"

/**
 * The editorial lifecycle, as actions.
 *
 * Prompt 54 Part 4.2, 4.3, 4.6 and 4.9. Every one of these is admin-only and
 * every one writes through lib/studio/workflow-repo.ts, so the state machine and
 * its audit row are the only way a status changes. Nothing here is a shortcut
 * around the graph: a move the graph refuses comes back as a readable sentence.
 */

import { revalidatePath } from "next/cache"
import { requireAdminSession } from "@/lib/contributors/session"
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { applyTransition } from "@/lib/studio/workflow-repo"
import { isWorkflowStatus, type WorkflowStatus } from "@/lib/studio/workflow"
import { publishScheduledSubmission } from "@/lib/contributors/scheduled-publish"

export type LifecycleResult = { ok: true; message: string } | { ok: false; error: string }

function revalidateSubmissionSurfaces(submissionId: number) {
  revalidatePath("/admin/submissions")
  revalidatePath(`/admin/submissions/${submissionId}`)
  revalidatePath("/contributor")
  revalidatePath("/contributor/articles")
}

/** 4.2 / 4.9: one move, from the admin review screen. */
export async function transitionSubmissionAction(input: {
  submissionId: number
  to: string
  note?: string
  scheduleAt?: string | null
}): Promise<LifecycleResult> {
  const session = await requireAdminSession()
  const submissionId = Number(input.submissionId)
  if (!Number.isInteger(submissionId) || submissionId <= 0) return { ok: false, error: "Unknown submission." }
  if (!isWorkflowStatus(String(input.to))) return { ok: false, error: "Unknown status." }

  let scheduleAt: Date | null = null
  if (input.scheduleAt) {
    scheduleAt = new Date(input.scheduleAt)
    if (Number.isNaN(scheduleAt.getTime())) return { ok: false, error: "That date and time could not be read." }
  }

  const result = await applyTransition({
    submissionId,
    to: input.to as WorkflowStatus,
    actor: "admin",
    actorName: session.email ?? null,
    note: input.note ?? null,
    scheduledFor: scheduleAt,
  })

  if (!result.ok) return { ok: false, error: result.reason }

  // Publishing from the review screen is the human path: it goes through the
  // same publisher the clock uses once the submission is already scheduled.
  if (result.status === "published") {
    const outcome = await publishScheduledSubmission(submissionId)
    if (!outcome.ok) {
      // The status moved but no post exists. Say so plainly rather than
      // pretending the article is live.
      return {
        ok: false,
        error:
          outcome.reason === "not_due"
            ? "The status changed but the article could not be published. Check the submission's content and try again."
            : "The article could not be published just now.",
      }
    }
    revalidatePath(`/blog/${outcome.slug}`)
    revalidatePath("/blog")
  }

  revalidateSubmissionSurfaces(submissionId)
  return { ok: true, message: "Updated." }
}

/**
 * 4.6: archive a live article. The row stays (so it can be restored and so the
 * slug is remembered); the URL stops serving it because every public query and
 * the reader page filter on archived_at.
 */
export async function archivePostAction(input: { postId: number; reason?: string }): Promise<LifecycleResult> {
  await requireAdminSession()
  const postId = Number(input.postId)
  if (!Number.isInteger(postId) || postId <= 0) return { ok: false, error: "Unknown article." }
  const reason = (input.reason ?? "").trim().slice(0, 300) || null

  const rows = await sql`
    UPDATE posts
       SET archived_at = now(),
           archive_reason = ${reason}::text
     WHERE id = ${postId}::int
       AND archived_at IS NULL
     RETURNING id, slug
  `
  const row = rows[0]
  if (!row) return { ok: false, error: "That article is already archived, or no longer exists." }

  // Remember the address. A later article must not inherit it silently.
  try {
    await sql`
      INSERT INTO post_slug_tombstones (slug, post_id, reason)
      VALUES (${String(row.slug)}::text, ${postId}::int, ${reason}::text)
      ON CONFLICT (slug) DO UPDATE
        SET post_id = EXCLUDED.post_id,
            archived_at = now(),
            reason = EXCLUDED.reason
    `
  } catch (error) {
    logOnce("archive-tombstone", error)
  }

  revalidatePath(`/blog/${row.slug}`)
  revalidatePath("/blog")
  revalidatePath("/sitemap.xml")
  revalidatePath("/rss.xml")
  revalidatePath("/admin/posts")
  return { ok: true, message: "Archived. The URL no longer serves the article." }
}

/** 4.6, the other direction: restore an archived article to the public site. */
export async function restorePostAction(input: { postId: number }): Promise<LifecycleResult> {
  await requireAdminSession()
  const postId = Number(input.postId)
  if (!Number.isInteger(postId) || postId <= 0) return { ok: false, error: "Unknown article." }

  const rows = await sql`
    UPDATE posts
       SET archived_at = NULL,
           archive_reason = NULL
     WHERE id = ${postId}::int
       AND archived_at IS NOT NULL
     RETURNING id, slug
  `
  const row = rows[0]
  if (!row) return { ok: false, error: "That article is not archived." }

  try {
    await sql`DELETE FROM post_slug_tombstones WHERE slug = ${String(row.slug)}::text`
  } catch (error) {
    logOnce("restore-tombstone", error)
  }

  revalidatePath(`/blog/${row.slug}`)
  revalidatePath("/blog")
  revalidatePath("/sitemap.xml")
  revalidatePath("/rss.xml")
  revalidatePath("/admin/posts")
  return { ok: true, message: "Restored." }
}
