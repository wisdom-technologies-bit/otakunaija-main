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
import { createPost, updatePost, getAdminPostById } from "@/lib/admin-queries"
import { resolveReadTime, countWords, validOverride } from "@/lib/studio/read-time"
import { normaliseTags, MAX_CONTRIBUTOR_TAGS } from "@/lib/studio/tags"
import { sql } from "@/lib/db"
import { checkMentions, syncMentions } from "@/lib/studio/mentions"
import { logOnce } from "@/lib/log-once"

/**
 * A revision checkpoint that could not be written must not fail the save or the
 * submission, but it must not vanish either: log the first of each message.
 */
import { getCurrentSession } from "@/lib/auth"
import { requireContributorForAction } from "@/lib/contributors/session"
import {
  getSubmissionForContributor,
  saveSubmissionDraft,
  saveSubmissionDraftGuarded,
  type SubmissionRow,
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
import { markdownToDoc } from "@/lib/studio/serialize-markdown"
import { docToMarkdown } from "@/lib/studio/serialize-markdown"
import { recordSlugChange } from "@/lib/studio/slug-redirects"
import { prepareStudio, parseDoc, type StudioPayload as Payload } from "@/lib/studio/prepare"
import { hashContent } from "@/lib/studio/hash"
import { recordCheckOverride, validOverrideReason, MIN_OVERRIDE_REASON } from "@/lib/studio/check-overrides"
import {
  getRevision,
  listRevisionSummaries,
  recordRevision,
  type RevisionSummary,
} from "@/lib/studio/revisions"

export type StudioConflictCopy = {
  version: number
  /** The copy the server holds now, as JSON, or "" for a markdown-only draft. */
  docJson: string
  markdown: string
  savedAt?: number
  meta: {
    title: string
    excerpt: string
    category: string
    tags: string[]
    coverImage: string
    coverCredit: string
    coverAlt: string
    sources: { url: string; label: string }[]
    readTime: number | null
  }
}

export type StudioSaveResult = {
  ok: boolean
  message: string
  savedAt?: number
  wordCount?: number
  /** Top-level block to scroll to when the write was rejected. */
  locate?: number
  /** The row version after a successful write; the next write builds on it. */
  version?: number
  /** Admin posts: a hash of the stored document, used as the base for the next save. */
  hash?: string
  /**
   * Set when someone else saved this draft since the client last read it. The
   * editor shows keep-mine / take-theirs / compare instead of overwriting.
   */
  conflict?: StudioConflictCopy
}
export type StudioSubmitResult = StudioSaveResult & { failures?: string[] }

// ---------------------------------------------------------------------------
// Contributor
// ---------------------------------------------------------------------------

export async function saveStudioDraftAction(
  id: number,
  payload: Payload,
  baseVersion?: number | null,
): Promise<StudioSaveResult> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const prepared = prepareStudio(payload, "contributor")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }

  const existing = await getSubmissionForContributor(id, contributor.id)
  if (!existing) return { ok: false, message: "That draft was not found." }
  if (existing.status !== "draft" && existing.status !== "changes_requested") {
    return { ok: false, message: "This submission is read-only while it waits for review." }
  }

  const outcome = await saveSubmissionDraftGuarded(
    id,
    contributor.id,
    {
      title: prepared.meta.title,
      excerpt: prepared.meta.excerpt,
      category: prepared.meta.category,
      tags: prepared.meta.tags,
      coverImage: prepared.meta.coverImage,
      coverCredit: prepared.meta.coverCredit,
      coverAlt: prepared.meta.coverAlt,
      contentMd: prepared.markdown,
      contentJson: prepared.doc,
      sources: prepared.meta.sources,
      wordCount: prepared.wordCount,
      readTimeOverride: prepared.meta.readTime,
    },
    baseVersion ?? null,
  )

  if (outcome.status === "conflict") {
    return {
      ok: false,
      message: "This draft was saved somewhere else since you opened it.",
      conflict: conflictCopy(outcome.row),
    }
  }
  if (outcome.status === "not-found") {
    return { ok: false, message: "This submission is read-only while it waits for review." }
  }
  const saved = outcome.row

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
  }).catch((error) => logOnce("studio-revision", error))

  return { ok: true, message: "Saved", savedAt: Date.now(), wordCount: saved.word_count, version: saved.version }
}

/** The server's copy of a draft, in the shape the editor can adopt. */
function conflictCopy(row: SubmissionRow): StudioConflictCopy {
  return {
    version: row.version,
    docJson: row.content_json ? JSON.stringify(row.content_json) : "",
    markdown: row.content_md ?? "",
    savedAt: row.updated_at ? new Date(row.updated_at).getTime() : undefined,
    meta: {
      title: row.title ?? "",
      excerpt: row.excerpt ?? "",
      category: row.category ?? "",
      tags: row.tags ?? [],
      coverImage: row.cover_image ?? "",
      coverCredit: row.cover_credit ?? "",
      coverAlt: row.cover_alt ?? "",
      sources: row.sources ?? [],
      readTime: row.read_time_override ?? null,
    },
  }
}

export async function submitStudioForReviewAction(id: number, payload: Payload): Promise<StudioSubmitResult> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const prepared = prepareStudio(payload, "contributor")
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
    coverAlt: prepared.meta.coverAlt,
    contentMd: prepared.markdown,
    contentJson: prepared.doc,
    sources: prepared.meta.sources,
    wordCount: prepared.wordCount,
    similarity,
    readTimeOverride: prepared.meta.readTime,
  })
  if (!submitted) return { ok: false, message: "This submission has already been sent for review." }

  // Mentions for the submission itself, so the review screen can show them and
  // a pending suggestion the writer used is visible while it waits.
  const submissionMentions = await checkMentions(prepared.doc, { contributorId: contributor.id })
  await syncMentions("submission", id, submissionMentions.mentions).catch((error) => logOnce("mentions", error))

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
  }).catch((error) => logOnce("studio-revision", error))

  void sendSubmissionReceivedEmail({
    to: contributor.email,
    title: prepared.meta.title,
    submissionId: submitted.id,
    siteUrl: newsletterConfig().siteUrl,
  }).catch((error) => logOnce("studio-email", error))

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
function postInputFromPrepared(prepared: ReturnType<typeof prepareStudio> & { ok: true }, doc: unknown) {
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

export async function saveAdminStudioDocAction(
  postId: number,
  payload: Payload,
  baseHash?: string | null,
): Promise<StudioSaveResult> {
  await requireAdmin()

  const prepared = prepareStudio(payload, "admin")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }
  if (!prepared.meta.title.trim()) return { ok: false, message: "Add a title before saving." }

  // posts has no version column, so the guard is a hash of the stored document:
  // if it moved since this tab read it, the write is refused and the current
  // copy is handed back for the keep-mine / take-theirs dialog.
  if (baseHash) {
    const current = await getAdminPostById(postId)
    if (!current) return { ok: false, message: "That post could not be found. It may have been deleted." }
    const currentHash = hashContent(current.content_json ?? null)
    if (currentHash !== baseHash) {
      return {
        ok: false,
        message: "This post was changed somewhere else since you opened it.",
        conflict: {
          version: 0,
          docJson: current.content_json ? JSON.stringify(current.content_json) : "",
          markdown: current.content ?? "",
          meta: {
            title: current.title ?? "",
            excerpt: current.excerpt ?? "",
            category: current.category ?? "",
            tags: current.tags ?? [],
            coverImage: current.cover_image ?? "",
            coverCredit: "",
            coverAlt: "",
            sources: [],
            readTime: current.read_time ?? null,
          },
        },
      }
    }
  }

  let saved
  try {
    saved = await updatePost({ id: postId, ...postInputFromPrepared(prepared, prepared.doc) })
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
  }).catch((error) => logOnce("studio-revision", error))

  revalidatePath("/admin/posts")
  revalidatePath(`/admin/posts/${postId}/edit`)
  // Prompt 54 Part 2.1: the reader page is ISR now, so an edit to a post that is
  // already live has to drop its cached copy or the correction waits for the
  // 300s safety net. A draft has no public URL and skips this.
  if (saved.slug && saved.published_at) {
    revalidatePath(`/blog/${saved.slug}`)
    revalidatePath("/blog")
  }
  return {
    ok: true,
    message: "Saved",
    savedAt: Date.now(),
    wordCount: prepared.wordCount,
    version: 0,
    // The next save builds on this hash, so a second tab cannot overwrite.
    hash: hashContent(saved.content_json ?? prepared.doc),
  }
}

export async function publishAdminStudioDocAction(postId: number, payload: Payload): Promise<StudioSubmitResult> {
  const admin = await requireAdmin()

  const prepared = prepareStudio(payload, "admin")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }
  // Alt text, credit and the other blockers are enforced here for admins too,
  // but an editor may override them WITH A REASON, which is recorded. The
  // difference from a contributor is the recorded override, never a silent pass.
  if (prepared.report.blocking.length > 0) {
    const reason = validOverrideReason(payload.checkOverride)
    if (!reason) {
      return {
        ok: false,
        message: `These must be fixed before publishing. An editor can publish anyway by giving a reason (at least ${MIN_OVERRIDE_REASON} characters).`,
        failures: prepared.report.blocking.map((finding) => finding.message),
        locate: prepared.report.blocking[0]?.locate,
      }
    }
    await recordCheckOverride({
      postId,
      submissionId: null,
      actor: admin.email ?? "admin",
      reason,
      findings: prepared.report.blocking,
    })
  }

  // The slug before this save, so a rename can leave a redirect behind.
  const before = (await sql`SELECT slug FROM posts WHERE id = ${postId}`) as { slug: string }[]

  let post
  try {
    post = await updatePost({ id: postId, ...postInputFromPrepared(prepared, prepared.doc) })
  } catch {
    return { ok: false, message: "That post could not be published. It may have been deleted." }
  }

  // Mentions come from the validated document, never from the client.
  const mentionCheck = await checkMentions(prepared.doc)
  await syncMentions("post", post.id, mentionCheck.mentions).catch((error) => logOnce("mentions", error))

  if (before[0]?.slug && before[0].slug !== post.slug) {
    await recordSlugChange(post.id, before[0].slug, post.slug).catch((error) => logOnce("studio-redirect", error))
    revalidatePath(`/blog/${before[0].slug}`)
  }

  void enqueuePushEvent("post", post.id).catch((error) => logOnce("push", error))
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

  const prepared = prepareStudio(payload, "admin")
  if (!prepared.ok) return { ok: false, message: prepared.message, locate: prepared.locate }
  if (!prepared.meta.title.trim()) return { ok: false, message: "Add a title before saving." }
  if (!prepared.meta.category) return { ok: false, message: "Pick a category before saving." }
  let overrideReason: string | null = null
  if (prepared.report.blocking.length > 0) {
    overrideReason = validOverrideReason(payload.checkOverride)
    if (!overrideReason) {
      return {
        ok: false,
        message: `These must be fixed before publishing. An editor can publish anyway by giving a reason (at least ${MIN_OVERRIDE_REASON} characters).`,
        failures: prepared.report.blocking.map((finding) => finding.message),
        locate: prepared.report.blocking[0]?.locate,
      }
    }
  }

  let post
  try {
    post = await createPost(postInputFromPrepared(prepared, prepared.doc))
  } catch {
    return { ok: false, message: "The post could not be created. Try again." }
  }

  if (overrideReason) {
    const admin = await requireAdmin()
    await recordCheckOverride({
      postId: post.id,
      submissionId: null,
      actor: admin.email ?? "admin",
      reason: overrideReason,
      findings: prepared.report.blocking,
    })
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

  void enqueuePushEvent("post", post.id).catch((error) => logOnce("push", error))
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
  }).catch((error) => logOnce("studio-revision", error))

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
  }).catch((error) => logOnce("studio-revision", error))

  revalidatePath(`/blog/${rows[0].slug}`)
  revalidatePath("/admin/posts")
  return { ok: true, message: "Version restored", docJson: JSON.stringify(doc) }
}
