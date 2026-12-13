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
import { archivePost, restoreFromArchive } from "@/lib/studio/archive"
import { revalidatePostSurfaces } from "@/lib/studio/revalidate"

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
    revalidatePostSurfaces({ slug: outcome.slug })
  }

  revalidateSubmissionSurfaces(submissionId)
  return { ok: true, message: "Updated." }
}

/**
 * 4.6: archive a live article.
 *
 * The row is COPIED to the archive store and then DELETED from `posts`, so no
 * public query can return it whatever it forgets to filter, the words are still
 * there for an editor, and the slug is tombstoned so a future article cannot
 * quietly inherit an address readers already shared. The old URL answers 410
 * Gone (or a 301 when a replacement was chosen) from the middleware.
 */
export async function archivePostAction(input: {
  postId: number
  reason?: string
  replacedBy?: string
}): Promise<LifecycleResult> {
  const session = await requireAdminSession()
  const postId = Number(input.postId)
  if (!Number.isInteger(postId) || postId <= 0) return { ok: false, error: "Unknown article." }
  const reason = (input.reason ?? "").trim().slice(0, 300) || null
  const replacedBy = (input.replacedBy ?? "").trim().slice(0, 200) || null

  const result = await archivePost({ postId, reason, archivedBy: session.email ?? null, replacedBy })
  if (!result.ok) return { ok: false, error: "That article no longer exists." }

  // A contributor keeps the record of their article and is told it came down.
  try {
    await sql`
      UPDATE contributor_submissions
         SET status = 'archived', post_id = NULL
       WHERE post_id = ${postId}::int
    `
  } catch (error) {
    logOnce("archive-submission", error)
  }

  return {
    ok: true,
    message: replacedBy
      ? `Archived. The old address now redirects to /blog/${replacedBy}.`
      : "Archived. The old address answers 410 Gone.",
  }
}

/** 4.6, the other direction: unarchive, as a DRAFT (never straight to published). */
export async function restorePostAction(input: { postId?: number; slug?: string }): Promise<LifecycleResult> {
  await requireAdminSession()
  const result = await restoreFromArchive({
    archiveId: Number.isInteger(input.postId) ? Number(input.postId) : undefined,
    slug: input.slug,
  })
  if (!result.ok) return { ok: false, error: "That article is not in the archive." }
  return {
    ok: true,
    message: `Restored as a draft: ${result.title}. Open it from the review screen to publish again.`,
  }
}
