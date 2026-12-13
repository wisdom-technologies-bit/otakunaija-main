"use server"

/**
 * Inline review comments: the server actions.
 *
 * Three guards, three callers:
 *   - addCommentAction / replyToCommentAction: an admin, or the submission's own
 *     contributor. The SQL in lib/contributors/comments.ts filters by identity,
 *     so a wrong id writes nothing rather than someone else's thread.
 *   - resolveCommentAction: admin only.
 *
 * Rate limited per caller so a stuck button cannot flood a thread. Every export
 * is async ("use server" modules may export nothing else).
 */

import { revalidatePath } from "next/cache"
import { requireAdminSession, requireContributorForAction } from "@/lib/contributors/session"
import { createComment, listComments, setCommentResolved, type Viewer } from "@/lib/contributors/comments"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"

const MINUTE = 60 * 1000
const commentLimiter = createRateLimiter({ limit: 20, windowMs: MINUTE })

export type CommentActionResult =
  | { ok: true; id: number }
  | { ok: false; error: string }

async function viewerFor(): Promise<Viewer> {
  // Admin first: an admin session and a contributor session are separate
  // cookies and are never interchangeable. An admin is not a contributor.
  try {
    const admin = await requireAdminSession()
    return { role: "admin", email: admin.email }
  } catch {
    const contributor = await requireContributorForAction()
    return { role: "contributor", contributorId: contributor.id, displayName: contributor.display_name }
  }
}

function limiterKey(viewer: Viewer): string {
  return viewer.role === "admin" ? `admin:${viewer.email}` : `contributor:${viewer.contributorId}`
}

export async function addCommentAction(input: {
  submissionId: number
  body: string
  quote?: string
  blockIndex?: number
  from?: number
  to?: number
}): Promise<CommentActionResult> {
  const viewer = await viewerFor()
  if (!commentLimiter.attempt(limiterKey(viewer), new Date())) {
    return { ok: false, error: "That is a lot of comments at once. Give it a minute." }
  }

  const result = await createComment(input, viewer)
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "unavailable"
          ? "Comments need the database update (docs/sql/reader-54.sql)."
          : (result.message ?? "The comment could not be saved."),
    }
  }
  revalidatePath(`/admin/submissions/${input.submissionId}`)
  revalidatePath(`/contributor/articles/${input.submissionId}/edit`)
  return { ok: true, id: result.comment.id }
}

export async function replyToCommentAction(input: {
  submissionId: number
  parentId: number
  body: string
}): Promise<CommentActionResult> {
  const viewer = await viewerFor()
  if (!commentLimiter.attempt(limiterKey(viewer), new Date())) {
    return { ok: false, error: "That is a lot of replies at once. Give it a minute." }
  }
  const result = await createComment(
    { submissionId: input.submissionId, body: input.body, parentId: input.parentId },
    viewer,
  )
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "unavailable"
          ? "Comments need the database update (docs/sql/reader-54.sql)."
          : (result.message ?? "The reply could not be saved."),
    }
  }
  revalidatePath(`/admin/submissions/${input.submissionId}`)
  revalidatePath(`/contributor/articles/${input.submissionId}/edit`)
  return { ok: true, id: result.comment.id }
}

export async function resolveCommentAction(input: {
  submissionId: number
  commentId: number
  resolved: boolean
}): Promise<{ ok: boolean }> {
  const session = await requireAdminSession()
  const ok = await setCommentResolved({
    commentId: input.commentId,
    resolved: input.resolved,
    adminEmail: session.email,
  })
  revalidatePath(`/admin/submissions/${input.submissionId}`)
  revalidatePath(`/contributor/articles/${input.submissionId}/edit`)
  return { ok }
}

/** The thread, for a client that wants to refresh without a full reload. */
export async function listCommentsAction(submissionId: number): Promise<{ comments: unknown[] }> {
  const viewer = await viewerFor()
  return { comments: await listComments(submissionId, viewer) }
}
