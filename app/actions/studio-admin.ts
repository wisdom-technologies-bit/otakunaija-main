"use server"

/**
 * Admin-only studio management: slug redirects and the media library.
 *
 * Every action re-checks the admin session; the form fields are never trusted
 * on their own. `"use server"` rules: async exports only.
 */

import { revalidatePath } from "next/cache"
import { requireAdminSession } from "@/lib/contributors/session"
import { addManualRedirect, deleteSlugRedirect } from "@/lib/studio/slug-redirects"
import { deleteUnusedMediaAsset } from "@/lib/studio/media-assets"

export type RedirectActionResult = { ok: boolean; message: string }

export async function addRedirectAction(_prev: unknown, formData: FormData): Promise<RedirectActionResult> {
  await requireAdminSession()
  const fromSlug = String(formData.get("fromSlug") ?? "")
  const toSlug = String(formData.get("toSlug") ?? "")
  const postId = Number(formData.get("postId") ?? 0)

  const result = await addManualRedirect({
    fromSlug,
    toSlug: toSlug.trim() || undefined,
    postId: Number.isInteger(postId) && postId > 0 ? postId : undefined,
  })
  if (!result.ok) return { ok: false, message: result.error }

  revalidatePath("/admin/studio/redirects")
  return { ok: true, message: `/${result.fromSlug} now redirects to /blog/${result.toSlug}` }
}

export async function deleteRedirectAction(formData: FormData): Promise<void> {
  await requireAdminSession()
  const fromSlug = String(formData.get("fromSlug") ?? "")
  await deleteSlugRedirect(fromSlug)
  revalidatePath("/admin/studio/redirects")
}

export async function deleteMediaAssetAction(formData: FormData): Promise<void> {
  await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  if (!Number.isInteger(id) || id <= 0) return
  // A checkbox the browser requires before the form submits; checked again here
  // so a crafted POST cannot skip it.
  if (formData.get("confirm") !== "1") return
  await deleteUnusedMediaAsset(id)
  revalidatePath("/admin/studio/media")
}

// ---------------------------------------------------------------------------
// 1.4  "Check now" from the review screen.
// ---------------------------------------------------------------------------

import { createRateLimiter } from "@/lib/newsletter/rate-limit"
import { getAdminPostById } from "@/lib/admin-queries"
import { markdownToDoc } from "@/lib/studio/serialize-markdown"
import { normalizeStoredDoc } from "@/lib/studio/normalize"
import { collectExternalLinks } from "@/lib/studio/link-extract"
import { checkLinks } from "@/lib/studio/link-check"
import { recordLinkResults } from "@/lib/studio/link-checks-store"

/**
 * A link sweep is 25 server-side requests, so it is rate limited per instance:
 * one sweep per article per minute, and ten sweeps a minute overall. The limit
 * is in module memory (like the sign-in form), which is enough to stop a
 * double-click or a loop, not a distributed attacker; the nightly cron is the
 * real coverage.
 */
const perPostLimiter = createRateLimiter({ limit: 1, windowMs: 60_000 })
const globalLimiter = createRateLimiter({ limit: 10, windowMs: 60_000 })

export type LinkCheckActionResult = { ok: boolean; message: string; checked?: number; broken?: number }

export async function runLinkCheckAction(formData: FormData): Promise<void> {
  await requireAdminSession()
  const postId = Number(formData.get("postId") ?? 0)
  if (!Number.isInteger(postId) || postId <= 0) return
  const now = new Date()
  if (!perPostLimiter.attempt(`post:${postId}`, now) || !globalLimiter.attempt("global", now)) return

  const post = await getAdminPostById(postId)
  if (!post) return
  const doc = post.content_json ? normalizeStoredDoc(post.content_json) : markdownToDoc(post.content ?? "")
  const urls = collectExternalLinks(doc as never).map((link) => link.href)
  const results = await checkLinks(urls)
  await recordLinkResults(postId, results)
  revalidatePath(`/admin/submissions`)
  revalidatePath(`/admin/posts/${postId}/edit`)
}
