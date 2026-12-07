"use server"

/**
 * Studio editor actions.
 *
 * Both roles go through the same gate:
 *   1. the JSON is validated against the shared schema (lib/studio/validate.ts)
 *   2. the markdown is DERIVED from the JSON, never trusted from the client
 *   3. the blocking checks run again here, so a client that skipped the panel
 *      still cannot submit a broken article
 *
 * `'use server'` rules: this module exports async functions only.
 */

import { revalidatePath } from "next/cache"
import { enqueuePushEvent } from "@/lib/push"
import { createPost, updatePost } from "@/lib/admin-queries"
import { resolveReadTime, countWords, validOverride } from "@/lib/studio/read-time"
import { normaliseTags, MAX_CONTRIBUTOR_TAGS } from "@/lib/studio/tags"
import { sql } from "@/lib/db"
import { getCurrentSession } from "@/lib/auth"
import { requireContributorForAction } from "@/lib/contributors/session"
import {
  getSubmissionForContributor,
  saveSubmissionDraft,
  submitSubmission,
  loadSimilarityCandidates,
  getSubmissionCounts,
  type SubmissionSimilarity,
} from "@/lib/contributors/repo"
import { checkSubmissionLimits } from "@/lib/contributors/limits"
import { detectPatterns, findDuplicates } from "@/lib/contributors/similarity"
import { extractMarkdownLinks } from "@/lib/contributors/markdown"
import { sendSubmissionReceivedEmail } from "@/lib/contributors/email"
import { newsletterConfig } from "@/lib/newsletter/config"
import type { TrustLevel } from "@/lib/contributors/constants"
import { validateStudioDoc, firstIssue } from "@/lib/studio/validate"
import { docToMarkdown, markdownToDoc } from "@/lib/studio/serialize-markdown"
import { runChecks, type CheckMeta } from "@/lib/studio/checks"
import {
  getRevision,
  listRevisionSummaries,
  recordRevision,
  type RevisionSummary,
} from "@/lib/studio/revisions"

export type StudioSaveResult = {
  ok: boolean
  message: string
  savedAt?: number
  wordCount?: number
  /** Top-level block to scroll to when the write was rejected. */
  locate?: number
}
export type StudioSubmitResult = StudioSaveResult & { failures?: string[] }

type Payload = {
  /** JSON string: see the note on StudioEditorPayload. */
  docJson?: string
  title?: string
  excerpt?: string
  category?: string
  tags?: string[]
  coverImage?: string
  coverAlt?: string
  coverCredit?: string
  sources?: { url: string; label: string }[]
  slug?: string
  author?: string
  readTime?: number | null
  featured?: boolean
  trending?: boolean
}

function normalise(payload: Payload) {
  return {
    title: String(payload.title ?? "").slice(0, 200),
    excerpt: String(payload.excerpt ?? "").slice(0, 400),
    category: String(payload.category ?? "").slice(0, 40),
    tags: Array.isArray(payload.tags) ? payload.tags.slice(0, 12).map((tag) => String(tag).slice(0, 30)) : [],
    coverImage: String(payload.coverImage ?? "").slice(0, 1000),
    coverAlt: String(payload.coverAlt ?? "").slice(0, 300),
    coverCredit: String(payload.coverCredit ?? "").slice(0, 200),
    sources: Array.isArray(payload.sources)
      ? payload.sources.slice(0, 12).map((source) => ({
          url: String(source?.url ?? "").slice(0, 1000),
          label: String(source?.label ?? "").slice(0, 120),
        }))
      : [],
    slug: String(payload.slug ?? "").slice(0, 120),
    author: String(payload.author ?? "").slice(0, 120),
    readTime: validOverride(payload.readTime),
    featured: Boolean(payload.featured),
    trending: Boolean(payload.trending),
  }
}

/** Validates and derives. One place, so save and submit cannot disagree. */
function parseDoc(docJson: unknown): unknown {
  if (typeof docJson !== "string" || docJson.length === 0) return null
  try {
    return JSON.parse(docJson)
  } catch {
    return null
  }
}

function prepare(payload: Payload, role: "contributor" | "admin") {
  const parsedDoc = parseDoc(payload.docJson)
  if (parsedDoc === null) {
    return { ok: false as const, message: "The document could not be read. Reload the editor and try again." }
  }
  const validation = validateStudioDoc(parsedDoc)
  if (!validation.ok) {
    const issue = firstIssue(validation)
    return { ok: false as const, message: issue.message, locate: issue.locate }
  }
  const meta = normalise(payload)
  // The validated document is the NORMALISED one: null/empty/default attributes
  // are gone, so what we store is what the schema actually means.
  const doc = validation.doc
  const markdown = docToMarkdown(doc)
  const checkMeta: CheckMeta = {
    ...meta,
    tags: meta.tags,
    sources: meta.sources,
    role,
  }
  const report = runChecks(doc as never, checkMeta)
  return { ok: true as const, meta, doc, markdown, report, wordCount: validation.wordCount }
}

// ---------------------------------------------------------------------------
// Contributor
// ---------------------------------------------------------------------------

export async function saveStudioDraftAction(id: number, payload: Payload): Promise<StudioSaveResult> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const prepared = prepare(payload, "contributor")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }

  const existing = await getSubmissionForContributor(id, contributor.id)
  if (!existing) return { ok: false, message: "That draft was not found." }
  if (existing.status !== "draft" && existing.status !== "changes_requested") {
    return { ok: false, message: "This submission is read-only while it waits for review." }
  }

  const saved = await saveSubmissionDraft(id, contributor.id, {
    title: prepared.meta.title,
    excerpt: prepared.meta.excerpt,
    category: prepared.meta.category,
    tags: prepared.meta.tags,
    coverImage: prepared.meta.coverImage,
    coverCredit: prepared.meta.coverCredit,
    contentMd: prepared.markdown,
    contentJson: prepared.doc,
    sources: prepared.meta.sources,
    wordCount: prepared.wordCount,
    readTimeOverride: prepared.meta.readTime,
  })
  if (!saved) return { ok: false, message: "This submission is read-only while it waits for review." }

  void recordRevision({
    entityType: "submission",
    entityId: id,
    contributorId: contributor.id,
    version: saved.version,
    title: prepared.meta.title,
    excerpt: prepared.meta.excerpt,
    contentJson: prepared.doc,
    contentMd: prepared.markdown,
    wordCount: saved.word_count,
    reason: "autosave_checkpoint",
  }).catch(() => {})

  return { ok: true, message: "Saved", savedAt: Date.now(), wordCount: saved.word_count }
}

export async function submitStudioForReviewAction(id: number, payload: Payload): Promise<StudioSubmitResult> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const prepared = prepare(payload, "contributor")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }

  const existing = await getSubmissionForContributor(id, contributor.id)
  if (!existing) return { ok: false, message: "That draft was not found." }
  if (existing.status !== "draft" && existing.status !== "changes_requested") {
    return { ok: false, message: "This submission has already been sent for review." }
  }

  if (!prepared.report.canSubmit) {
    return {
      ok: false,
      message: "Finish the checks before submitting.",
      failures: prepared.report.blocking.map((finding) => finding.message),
    }
  }

  const counts = await getSubmissionCounts(contributor.id)
  const verdict = checkSubmissionLimits((contributor.trust_level as TrustLevel) ?? 0, counts)
  if (!verdict.allowed) return { ok: false, message: verdict.message }

  const similarity: SubmissionSimilarity = { computedAt: new Date().toISOString() }
  try {
    const candidates = await loadSimilarityCandidates(id)
    const duplicates = findDuplicates({ title: prepared.meta.title, body: prepared.markdown }, candidates)
    similarity.titleMatches = duplicates.titleMatches
    similarity.bodyMatches = duplicates.bodyMatches
    similarity.patterns = detectPatterns(prepared.markdown, extractMarkdownLinks(prepared.markdown))
  } catch {
    similarity.patterns = [{ code: "check_failed", detail: "the duplicate check could not run" }]
  }

  const submitted = await submitSubmission(id, contributor.id, {
    title: prepared.meta.title,
    slug: slugifyTitle(prepared.meta.title),
    excerpt: prepared.meta.excerpt,
    category: prepared.meta.category,
    tags: prepared.meta.tags,
    coverImage: prepared.meta.coverImage,
    coverCredit: prepared.meta.coverCredit,
    contentMd: prepared.markdown,
    contentJson: prepared.doc,
    sources: prepared.meta.sources,
    wordCount: prepared.wordCount,
    similarity,
    readTimeOverride: prepared.meta.readTime,
  })
  if (!submitted) return { ok: false, message: "This submission has already been sent for review." }

  void recordRevision({
    entityType: "submission",
    entityId: id,
    contributorId: contributor.id,
    version: submitted.version,
    title: prepared.meta.title,
    excerpt: prepared.meta.excerpt,
    contentJson: prepared.doc,
    contentMd: prepared.markdown,
    wordCount: submitted.word_count,
    reason: "submit",
  }).catch(() => {})

  void sendSubmissionReceivedEmail({
    to: contributor.email,
    title: prepared.meta.title,
    submissionId: submitted.id,
    siteUrl: newsletterConfig().siteUrl,
  }).catch(() => {})

  revalidatePath("/contributor")
  revalidatePath("/contributor/articles")
  revalidatePath("/admin/submissions")

  return { ok: true, message: "Submitted for review", wordCount: submitted.word_count }
}

function slugifyTitle(title: string): string {
  return title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 90)
}

// ---------------------------------------------------------------------------
// Admin
// ---------------------------------------------------------------------------

async function requireAdmin() {
  const session = await getCurrentSession()
  if (!session) throw new Error("Not signed in")
  return session
}

/**
 * The post fields the studio writes. One builder, so save, publish and create
 * cannot drift apart.
 */
function postInputFromPrepared(prepared: ReturnType<typeof prepare> & { ok: true }, doc: unknown) {
  const words = countWords(prepared.markdown)
  return {
    title: prepared.meta.title,
    excerpt: prepared.meta.excerpt,
    content: prepared.markdown,
    category: prepared.meta.category || "News",
    cover_image: prepared.meta.coverImage || null,
    author: prepared.meta.author || "OtakuNaija Team",
    tags: prepared.meta.tags,
    featured: prepared.meta.featured,
    trending: prepared.meta.trending,
    read_time: resolveReadTime(words, prepared.meta.readTime),
    slug: prepared.meta.slug || undefined,
    content_json: doc,
    writeContentJson: true,
  }
}

export async function saveAdminStudioDocAction(postId: number, payload: Payload): Promise<StudioSaveResult> {
  await requireAdmin()

  const prepared = prepare(payload, "admin")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }
  if (!prepared.meta.title.trim()) return { ok: false, message: "Add a title before saving." }

  try {
    await updatePost({ id: postId, ...postInputFromPrepared(prepared, prepared.doc) })
  } catch {
    return { ok: false, message: "That post could not be saved. It may have been deleted." }
  }

  void recordRevision({
    entityType: "post",
    entityId: postId,
    editorEmail: null,
    version: 1,
    title: prepared.meta.title,
    excerpt: prepared.meta.excerpt,
    contentJson: prepared.doc,
    contentMd: prepared.markdown,
    wordCount: prepared.wordCount,
    reason: "admin_edit",
  }).catch(() => {})

  revalidatePath("/admin/posts")
  revalidatePath(`/admin/posts/${postId}/edit`)
  return { ok: true, message: "Saved", savedAt: Date.now(), wordCount: prepared.wordCount }
}

export async function publishAdminStudioDocAction(postId: number, payload: Payload): Promise<StudioSubmitResult> {
  await requireAdmin()

  const prepared = prepare(payload, "admin")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }
  // Alt text, credit and the other blockers are enforced here for admins too:
  // a live article with an undescribed image is a published defect.
  if (prepared.report.blocking.length > 0) {
    return {
      ok: false,
      message: "These must be fixed before publishing.",
      failures: prepared.report.blocking.map((finding) => finding.message),
      locate: prepared.report.blocking[0]?.locate,
    }
  }

  let post
  try {
    post = await updatePost({ id: postId, ...postInputFromPrepared(prepared, prepared.doc) })
  } catch {
    return { ok: false, message: "That post could not be published. It may have been deleted." }
  }

  void enqueuePushEvent("post", post.id).catch(() => {})
  revalidatePath("/blog")
  revalidatePath(`/blog/${post.slug}`)
  revalidatePath("/admin/posts")
  revalidatePath("/rss.xml")
  revalidatePath("/sitemap.xml")
  return { ok: true, message: "Published", wordCount: prepared.wordCount }
}

/**
 * Creates a post from the studio. Used by /admin/posts/new, including the
 * news-automation prefill, and returns the new id so the client can move to the
 * edit URL.
 */
export async function createAdminStudioPostAction(
  payload: Payload,
  options: { newsId?: number } = {},
): Promise<StudioSubmitResult & { postId?: number }> {
  await requireAdmin()

  const prepared = prepare(payload, "admin")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }
  if (!prepared.meta.title.trim()) return { ok: false, message: "Add a title before saving." }
  if (!prepared.meta.category) return { ok: false, message: "Pick a category before saving." }

  let post
  try {
    post = await createPost(postInputFromPrepared(prepared, prepared.doc))
  } catch {
    return { ok: false, message: "The post could not be created. Try again." }
  }

  const newsId = options.newsId
  if (newsId && Number.isInteger(newsId) && newsId > 0) {
    try {
      const baseUrl = process.env.NEWS_API_URL
      const apiKey = process.env.NEWS_API_KEY
      if (!baseUrl || !apiKey) throw new Error("News API is not configured")
      const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/news/${newsId}/mark-inserted`, {
        method: "POST",
        headers: { "X-News-Api-Key": apiKey },
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) throw new Error(`News API returned ${response.status}`)
    } catch (error) {
      console.error("[admin] Failed to mark news item as inserted", error)
    }
  }

  void enqueuePushEvent("post", post.id).catch(() => {})
  revalidatePath("/admin/posts")
  revalidatePath("/blog")
  return { ok: true, message: "Post created", wordCount: prepared.wordCount, postId: post.id }
}

// ---------------------------------------------------------------------------
// History panel
// ---------------------------------------------------------------------------

/** The last revisions of one document, each compared with what is on screen. */
export async function listStudioRevisionsAction(
  id: number,
  currentDocJson: string,
): Promise<{ ok: boolean; revisions: RevisionSummary[]; message?: string }> {
  try {
    return await readRevisions(id, currentDocJson)
  } catch (error) {
    // Never let a history read surface as an unhandled action error: the panel
    // then looks like it is still loading.
    console.error("[studio] history read failed", error)
    return { ok: false, revisions: [], message: "The version history could not be loaded." }
  }
}

async function readRevisions(
  id: number,
  currentDocJson: string,
): Promise<{ ok: boolean; revisions: RevisionSummary[]; message?: string }> {
  let entityType: "submission" | "post"
  let entityId = id

  try {
    const contributor = await requireContributorForAction()
    const existing = await getSubmissionForContributor(id, contributor.id)
    if (!existing) return { ok: false, revisions: [], message: "That draft was not found." }
    entityType = "submission"
    entityId = existing.id
  } catch {
    // Not a contributor: admins may read a post's history instead.
    try {
      await requireAdmin()
    } catch {
      return { ok: false, revisions: [], message: "Sign in to see the history." }
    }
    entityType = "post"
  }

  const parsed = parseDoc(currentDocJson)
  const currentMd = parsed ? docToMarkdown(parsed as Record<string, unknown>) : ""
  const revisions = await listRevisionSummaries(entityType, entityId, currentMd)
  return { ok: true, revisions }
}

/**
 * Restores one revision into the draft.
 *
 * The restore is itself a revision (`reason = 'restore'`), so restoring the
 * wrong thing is undoable in the same panel.
 */
export async function restoreStudioRevisionAction(
  id: number,
  revisionId: string,
): Promise<{ ok: boolean; message: string; docJson?: string }> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const existing = await getSubmissionForContributor(id, contributor.id)
  if (!existing) return { ok: false, message: "That draft was not found." }
  if (existing.status !== "draft" && existing.status !== "changes_requested") {
    return { ok: false, message: "This submission is read-only while it waits for review." }
  }

  const revision = await getRevision(revisionId, "submission", existing.id)
  if (!revision) return { ok: false, message: "That version is no longer available." }

  const doc = revision.content_json ?? (revision.content_md ? parseDoc(JSON.stringify(markdownToDoc(revision.content_md))) : null)
  if (!doc) return { ok: false, message: "That version has no content to restore." }

  const markdown = docToMarkdown(doc as Record<string, unknown>)
  const saved = await saveSubmissionDraft(id, contributor.id, {
    title: revision.title ?? existing.title,
    excerpt: revision.excerpt ?? existing.excerpt ?? "",
    category: existing.category ?? "",
    tags: existing.tags ?? [],
    coverImage: existing.cover_image ?? "",
    coverCredit: existing.cover_credit ?? "",
    contentMd: markdown,
    contentJson: doc,
    sources: (existing.sources as { url: string; label: string }[] | null) ?? [],
    wordCount: revision.word_count ?? 0,
  })
  if (!saved) return { ok: false, message: "Could not restore that version." }

  void recordRevision({
    entityType: "submission",
    entityId: existing.id,
    contributorId: contributor.id,
    version: saved.version,
    title: saved.title,
    excerpt: saved.excerpt,
    contentJson: doc,
    contentMd: markdown,
    wordCount: saved.word_count,
    reason: "restore",
  }).catch(() => {})

  return { ok: true, message: "Version restored", docJson: JSON.stringify(doc) }
}

/**
 * The same restore, for an editor working on a live post.
 *
 * It writes `posts` directly and records the restore as a revision, so an editor
 * who reverts the wrong version can revert the revert.
 */
export async function restoreAdminStudioRevisionAction(
  postId: number,
  revisionId: string,
): Promise<{ ok: boolean; message: string; docJson?: string }> {
  await requireAdmin()

  const revision = await getRevision(revisionId, "post", postId)
  if (!revision) return { ok: false, message: "That version is no longer available." }

  const doc =
    revision.content_json ??
    (revision.content_md ? parseDoc(JSON.stringify(markdownToDoc(revision.content_md))) : null)
  if (!doc) return { ok: false, message: "That version has no content to restore." }

  const markdown = docToMarkdown(doc as Record<string, unknown>)
  const rows = (await sql`
    UPDATE posts
       SET content_json = ${JSON.stringify(doc)}::jsonb,
           content = ${markdown}
     WHERE id = ${postId}
     RETURNING id, slug
  `) as unknown as { id: number; slug: string }[]
  if (rows.length === 0) return { ok: false, message: "That post was not found." }

  void recordRevision({
    entityType: "post",
    entityId: postId,
    version: revision.version,
    title: revision.title,
    excerpt: revision.excerpt,
    contentJson: doc,
    contentMd: markdown,
    wordCount: revision.word_count,
    reason: "restore",
  }).catch(() => {})

  revalidatePath(`/blog/${rows[0].slug}`)
  revalidatePath("/admin/posts")
  return { ok: true, message: "Version restored", docJson: JSON.stringify(doc) }
}
