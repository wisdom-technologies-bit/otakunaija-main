"use server"

/**
 * Admin review actions. Every one of them starts with `requireAdminSession()`,
 * which checks the ADMIN session cookie and email. A contributor cookie cannot
 * satisfy it (different cookie, different secret, no email in the payload).
 */

import { revalidatePath } from "next/cache"
import { z } from "zod"
import { newsletterConfig } from "@/lib/newsletter/config"
import { requireAdminSession } from "@/lib/contributors/session"
import {
  getContributorById,
  setContributorNotes,
  setContributorStatus,
  setContributorTrustLevel,
  getSubmissionForAdmin,
} from "@/lib/contributors/repo"
import {
  approveAndPublish,
  rejectSubmission,
  requestChanges,
  unpublishContributorPost,
} from "@/lib/contributors/publish"
import { afterPostPublish, afterPostUnpublish } from "@/lib/posts-publish"
import { openComments } from "@/lib/contributors/comments"
import {
  sendApprovedEmail,
  sendChangesRequestedEmail,
  sendRejectedEmail,
  sendSuspendedEmail,
} from "@/lib/contributors/email"

export type AdminActionState = { ok: boolean; message: string }

const GENERIC = "Something went wrong. Please try again."

const rejectReasonSchema = z.object({
  reason: z.string().trim().min(1, "Choose a reason"),
  detail: z.string().trim().max(2000).optional().default(""),
})

export async function approveSubmissionAction(
  _prev: AdminActionState | null,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Missing submission id" }

  const submission = await getSubmissionForAdmin(id)
  if (!submission) return { ok: false, message: "That submission was not found." }

  const contributor = await getContributorById(submission.contributor_id)
  if (!contributor) return { ok: false, message: "The contributor no longer exists." }

  const tags = String(formData.get("tags") ?? "")
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, 5)

  try {
    const outcome = await approveAndPublish({
      submission,
      contributorDisplayName: contributor.display_name,
      adminEmail: admin.email,
      edits: {
        title: String(formData.get("title") ?? submission.title),
        excerpt: String(formData.get("excerpt") ?? submission.excerpt ?? ""),
        contentMd: String(formData.get("contentMd") ?? submission.content_md),
        category: String(formData.get("category") ?? submission.category ?? ""),
        tags: tags.length ? tags : undefined,
        editorNote: String(formData.get("editorNote") ?? submission.editor_note ?? ""),
      },
    })

    if (!outcome.ok) {
      return {
        ok: false,
        message:
          outcome.reason === "not_reviewable"
            ? "This submission was already reviewed. Reload the page."
            : "Could not publish this submission.",
      }
    }

    await afterPostPublish({ id: outcome.postId, slug: outcome.slug })

    void sendApprovedEmail({
      to: contributor.email,
      title: String(formData.get("title") ?? submission.title),
      url: `${newsletterConfig().siteUrl}/blog/${outcome.slug}`,
    }).catch(() => {})

    revalidatePath("/admin/submissions")
    revalidatePath(`/admin/submissions/${id}`)
    return { ok: true, message: `Published at /blog/${outcome.slug}` }
  } catch {
    return { ok: false, message: GENERIC }
  }
}

export async function requestChangesAction(
  _prev: AdminActionState | null,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const note = String(formData.get("note") ?? "").trim()
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Missing submission id" }
  if (note.length < 10) return { ok: false, message: "Write a note the contributor can act on." }

  const submission = await getSubmissionForAdmin(id)
  if (!submission) return { ok: false, message: "That submission was not found." }

  const changed = await requestChanges({
    submissionId: id,
    contributorId: submission.contributor_id,
    adminEmail: admin.email,
    note,
  })
  if (!changed) return { ok: false, message: "This submission is no longer waiting for review." }

  const contributor = await getContributorById(submission.contributor_id)
  if (contributor) {
    // Bundle the open inline comments into the email, so the writer does not have
    // to open the studio to find out what the note is about.
    const openThread = await openComments(id)
    void sendChangesRequestedEmail({
      to: contributor.email,
      title: submission.title,
      note,
      siteUrl: newsletterConfig().siteUrl,
      comments: openThread.map((comment) => ({ quote: comment.anchor.quote, body: comment.body })),
    }).catch(() => {})
  }

  revalidatePath("/admin/submissions")
  revalidatePath(`/admin/submissions/${id}`)
  revalidatePath("/contributor")
  return { ok: true, message: "Changes requested and the contributor was emailed." }
}

export async function rejectSubmissionAction(
  _prev: AdminActionState | null,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const parsed = rejectReasonSchema.safeParse({
    reason: String(formData.get("reason") ?? ""),
    detail: String(formData.get("detail") ?? ""),
  })
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "Missing submission id" }
  if (!parsed.success) return { ok: false, message: parsed.error.issues[0]?.message ?? "Choose a reason" }

  const submission = await getSubmissionForAdmin(id)
  if (!submission) return { ok: false, message: "That submission was not found." }

  const reason = parsed.data.detail
    ? `${parsed.data.reason}. ${parsed.data.detail}`
    : parsed.data.reason

  const rejected = await rejectSubmission({
    submissionId: id,
    contributorId: submission.contributor_id,
    adminEmail: admin.email,
    reason,
  })
  if (!rejected) return { ok: false, message: "This submission is no longer waiting for review." }

  const contributor = await getContributorById(submission.contributor_id)
  if (contributor) {
    void sendRejectedEmail({ to: contributor.email, title: submission.title, reason }).catch(() => {})
  }

  revalidatePath("/admin/submissions")
  revalidatePath(`/admin/submissions/${id}`)
  revalidatePath("/contributor")
  return { ok: true, message: "Rejected and the contributor was emailed." }
}

export async function unpublishSubmissionAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  if (!Number.isInteger(id) || id <= 0) return

  const submission = await getSubmissionForAdmin(id)
  if (!submission) return

  const outcome = await unpublishContributorPost({
    submissionId: id,
    contributorId: submission.contributor_id,
    adminEmail: admin.email,
  })
  if (outcome.ok) {
    await afterPostUnpublish(outcome.slug)
  }
  revalidatePath("/admin/submissions")
  revalidatePath(`/admin/submissions/${id}`)
  revalidatePath("/contributor")
}

// ---------------------------------------------------------------------------
// Contributor account management
// ---------------------------------------------------------------------------

export async function setContributorStatusAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const status = String(formData.get("status") ?? "")
  if (!Number.isInteger(id) || id <= 0) return
  if (status !== "active" && status !== "suspended" && status !== "banned") return

  const contributor = await getContributorById(id)
  if (!contributor) return

  await setContributorStatus(id, status)
  if (status !== "active") {
    void sendSuspendedEmail({ to: contributor.email }).catch(() => {})
  }
  void admin
  revalidatePath("/admin/contributors")
  revalidatePath(`/admin/contributors/${id}`)
}

export async function setTrustLevelAction(formData: FormData): Promise<void> {
  await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const level = Number(formData.get("trustLevel") ?? 0)
  if (!Number.isInteger(id) || id <= 0) return
  if (level !== 0 && level !== 1 && level !== 2) return
  await setContributorTrustLevel(id, level)
  revalidatePath("/admin/contributors")
  revalidatePath(`/admin/contributors/${id}`)
}

export async function signOutContributorEverywhereAction(formData: FormData): Promise<void> {
  await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  if (!Number.isInteger(id) || id <= 0) return
  const { bumpContributorSessionVersion } = await import("@/lib/contributors/repo")
  await bumpContributorSessionVersion(id)
  revalidatePath("/admin/contributors")
  revalidatePath(`/admin/contributors/${id}`)
}

export async function saveContributorNotesAction(formData: FormData): Promise<void> {
  await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const notes = String(formData.get("notes") ?? "").slice(0, 5000)
  if (!Number.isInteger(id) || id <= 0) return
  await setContributorNotes(id, notes)
  revalidatePath(`/admin/contributors/${id}`)
}
