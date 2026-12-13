"use server"

/**
 * Submission actions: create a draft, autosave, submit for review, withdraw,
 * and start an edit of a live post.
 *
 * Everything is scoped by the session's contributor id. The `id` in the payload
 * is never trusted on its own: every UPDATE carries `AND contributor_id = $me`
 * and the action reads the row back through the scoped query.
 */

import { revalidatePath } from "next/cache"
import { redirect } from "next/navigation"
import { newsletterConfig } from "@/lib/newsletter/config"
import { requireContributorForAction } from "@/lib/contributors/session"
import {
  createSubmission,
  createEditSubmission,
  getContributorPost,
  getSubmissionCounts,
  getSubmissionForContributor,
  loadSimilarityCandidates,
  saveSubmissionDraft,
  submitSubmission,
  withdrawSubmission,
  deleteDraft,
  duplicateSubmission,
  findPendingEdit,
  type SubmissionSimilarity,
} from "@/lib/contributors/repo"
import { checkSubmissionLimits } from "@/lib/contributors/limits"
import { buildChecklist, failedItemLabels } from "@/lib/contributors/checklist"
import { detectPatterns, findDuplicates, sourceCopyScore } from "@/lib/contributors/similarity"
import { extractMarkdownLinks, sanitizeContributorMarkdown } from "@/lib/contributors/markdown"
import { fetchSourceText } from "@/lib/contributors/source-fetch"
import { submissionDraftSchema, type SubmissionDraftInput } from "@/lib/contributors/validation"
import { sendSubmissionReceivedEmail } from "@/lib/contributors/email"
import { allowedImageHosts } from "@/lib/contributors/images"
import type { TrustLevel } from "@/lib/contributors/constants"
import { slugify } from "@/lib/contributors/validation"

export type DraftState = {
  ok: boolean
  message: string
  savedAt?: number
  wordCount?: number
  failures?: string[]
  similarity?: SubmissionSimilarity
}

function siteHost(): string {
  try {
    return new URL(newsletterConfig().siteUrl).hostname
  } catch {
    return "otakunaija.name.ng"
  }
}

function parseDraft(payload: unknown): { ok: true; data: SubmissionDraftInput } | { ok: false; message: string } {
  const parsed = submissionDraftSchema.safeParse(payload)
  if (!parsed.success) {
    return { ok: false, message: parsed.error.issues[0]?.message ?? "Please check the form" }
  }
  return { ok: true, data: parsed.data }
}

export async function createDraftAction(): Promise<void> {
  const contributor = await requireContributorForAction()
  const counts = await getSubmissionCounts(contributor.id)
  const verdict = checkSubmissionLimits((contributor.trust_level as TrustLevel) ?? 0, counts)
  if (!verdict.allowed) {
    redirect(`/contributor?limit=${verdict.reason}`)
  }
  const submission = await createSubmission(contributor.id)
  redirect(`/contributor/articles/${submission.id}/edit`)
}

export async function saveDraftAction(id: number, payload: unknown): Promise<DraftState> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const parsed = parseDraft(payload)
  if (!parsed.ok) return { ok: false, message: parsed.message }

  const existing = await getSubmissionForContributor(id, contributor.id)
  if (!existing) return { ok: false, message: "That draft was not found." }
  if (existing.status !== "draft" && existing.status !== "changes_requested") {
    return { ok: false, message: "This submission is read-only while it waits for review." }
  }

  const data = parsed.data
  const saved = await saveSubmissionDraft(id, contributor.id, {
    title: data.title,
    excerpt: data.excerpt,
    category: data.category,
    tags: data.tags,
    coverImage: data.coverImage,
    coverCredit: data.coverCredit,
    coverAlt: data.coverAlt,
    contentMd: data.contentMd,
    sources: data.sources,
    wordCount: buildChecklist({
      ...data,
      categoryIsNews: data.category === "News",
      siteHost: siteHost(),
      imageHosts: allowedImageHosts(),
    }).wordCount,
  })
  if (!saved) return { ok: false, message: "This submission is read-only while it waits for review." }

  return {
    ok: true,
    message: "Saved",
    savedAt: Date.now(),
    wordCount: saved.word_count,
  }
}

export async function submitForReviewAction(id: number, payload: unknown): Promise<DraftState> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const parsed = parseDraft(payload)
  if (!parsed.ok) return { ok: false, message: parsed.message }
  const data = parsed.data

  const existing = await getSubmissionForContributor(id, contributor.id)
  if (!existing) return { ok: false, message: "That draft was not found." }
  if (existing.status !== "draft" && existing.status !== "changes_requested") {
    return { ok: false, message: "This submission has already been sent for review." }
  }

  const hosts = allowedImageHosts()
  const host = siteHost()
  const checklist = buildChecklist({
    ...data,
    categoryIsNews: data.category === "News",
    siteHost: host,
    imageHosts: hosts,
  })
  if (!checklist.canSubmit) {
    return {
      ok: false,
      message: "Finish the checklist before submitting.",
      failures: failedItemLabels(checklist),
    }
  }

  const counts = await getSubmissionCounts(contributor.id)
  const verdict = checkSubmissionLimits((contributor.trust_level as TrustLevel) ?? 0, counts)
  if (!verdict.allowed) return { ok: false, message: verdict.message }

  // --- Originality signals (stored, never auto-rejecting) -------------------
  const similarity: SubmissionSimilarity = { computedAt: new Date().toISOString() }
  try {
    const candidates = await loadSimilarityCandidates(id)
    const duplicates = findDuplicates({ title: data.title, body: data.contentMd }, candidates)
    similarity.titleMatches = duplicates.titleMatches
    similarity.bodyMatches = duplicates.bodyMatches
    similarity.patterns = detectPatterns(data.contentMd, extractMarkdownLinks(data.contentMd))
  } catch {
    similarity.patterns = [{ code: "check_failed", detail: "the duplicate check could not run" }]
  }

  const firstSource = data.sources.find((source) => /^https?:\/\//i.test(source.url.trim()))
  if (firstSource) {
    const fetched = await fetchSourceText(firstSource.url.trim())
    if (fetched.ok) {
      similarity.sourceCopy = {
        url: firstSource.url.trim(),
        score: sourceCopyScore(data.contentMd, fetched.text),
        checked: true,
      }
    } else {
      similarity.sourceCopy = {
        url: firstSource.url.trim(),
        score: 0,
        checked: false,
        note: `source could not be read (${fetched.reason})`,
      }
    }
  }

  const sanitizedBody = sanitizeContributorMarkdown(data.contentMd, hosts)
  const submitted = await submitSubmission(id, contributor.id, {
    title: data.title,
    slug: slugify(data.title),
    excerpt: data.excerpt,
    category: data.category,
    tags: data.tags,
    coverImage: data.coverImage,
    coverCredit: data.coverCredit,
    coverAlt: data.coverAlt,
    contentMd: sanitizedBody,
    sources: data.sources,
    wordCount: checklist.wordCount,
    similarity,
  })
  if (!submitted) return { ok: false, message: "This submission has already been sent for review." }

  void sendSubmissionReceivedEmail({
    to: contributor.email,
    title: data.title,
    submissionId: submitted.id,
    siteUrl: newsletterConfig().siteUrl,
  }).catch(() => {})

  revalidatePath("/contributor")
  revalidatePath("/contributor/articles")
  revalidatePath("/admin/submissions")

  return { ok: true, message: "Submitted for review", wordCount: submitted.word_count, similarity }
}

export async function withdrawSubmissionAction(formData: FormData): Promise<void> {
  const contributor = await requireContributorForAction()
  const id = Number(formData.get("id") ?? 0)
  if (Number.isInteger(id) && id > 0) {
    await withdrawSubmission(id, contributor.id)
  }
  revalidatePath("/contributor")
  revalidatePath("/contributor/articles")
  revalidatePath("/admin/submissions")
  redirect("/contributor?withdrawn=1")
}

export async function startEditAction(formData: FormData): Promise<void> {
  const contributor = await requireContributorForAction()
  const postId = Number(formData.get("postId") ?? 0)
  if (!Number.isInteger(postId) || postId <= 0) redirect("/contributor")

  const post = await getContributorPost(postId, contributor.id)
  if (!post) redirect("/contributor")

  const pending = await findPendingEdit(contributor.id, post.id)
  if (pending) redirect(`/contributor/articles/${pending.id}/edit`)

  const submission = await createEditSubmission(contributor.id, {
    id: post.id,
    title: post.title,
    excerpt: post.excerpt,
    content: post.content,
    category: post.category,
    tags: post.tags,
    cover_image: post.cover_image,
  })
  redirect(`/contributor/articles/${submission.id}/edit`)
}

/** Delete a draft (owner only, draft or withdrawn only). */
export async function deleteDraftAction(formData: FormData): Promise<void> {
  const contributor = await requireContributorForAction()
  const id = Number(formData.get("id"))
  if (!Number.isInteger(id) || id <= 0) return
  await deleteDraft(id, contributor.id)
  revalidatePath("/contributor/articles")
  revalidatePath("/contributor")
}

/** Duplicate any of your own submissions as a new draft. */
export async function duplicateDraftAction(formData: FormData): Promise<void> {
  const contributor = await requireContributorForAction()
  const id = Number(formData.get("id"))
  if (!Number.isInteger(id) || id <= 0) return

  const counts = await getSubmissionCounts(contributor.id)
  const verdict = checkSubmissionLimits((contributor.trust_level as TrustLevel) ?? 0, counts)
  if (!verdict.allowed) return

  const copy = await duplicateSubmission(id, contributor.id)
  revalidatePath("/contributor/articles")
  if (copy) redirect(`/contributor/articles/${copy.id}/edit`)
}
