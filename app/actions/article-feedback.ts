"use server"

/**
 * The article's two-way surfaces: the corrections log and the "report an error"
 * form. Prompt 54 Part 3.
 *
 * Three guards, three callers:
 *   - reportArticleErrorAction   public, honeypot + per-IP and per-post limits
 *   - addPostUpdateAction        admin only (the studio's Updates tab)
 *   - setReportStatusAction      admin only (the /admin/reports queue)
 *
 * Every export is async ("use server" modules may export nothing else) and every
 * guard runs INSIDE the action: an action is a public endpoint.
 */

import { createHash } from "node:crypto"
import { revalidatePath } from "next/cache"
import { requireAdminSession } from "@/lib/contributors/session"
import { currentClientIp, ipHashSecret } from "@/lib/contributors/request"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"
import {
  addPostUpdate,
  editPostUpdate,
  UPDATE_KINDS,
  type UpdateKind,
} from "@/lib/studio/corrections"
import {
  createErrorReport,
  setErrorReportStatus,
  ERROR_REPORT_STATUSES,
  type ErrorReportStatus,
} from "@/lib/studio/error-reports"
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"

const HOUR = 60 * 60 * 1000

/** Three reports per IP per hour, and the same per article: a reader who
 *  genuinely finds three separate errors can still send all three. */
const ipLimiter = createRateLimiter({ limit: 3, windowMs: HOUR })
const postLimiter = createRateLimiter({ limit: 3, windowMs: HOUR })

export type ReportErrorResult = { ok: true } | { ok: false; error: string }

/**
 * Cloudflare Turnstile, when its keys are configured. Without keys the check is
 * skipped entirely, so the form works on a deploy that has no Turnstile.
 */
async function turnstileOk(token: string | null, ip: string): Promise<boolean> {
  const secret = process.env.TURNSTILE_SECRET_KEY
  if (!secret) return true
  if (!token) return false
  try {
    const body = new URLSearchParams({ secret, response: token, remoteip: ip })
    const response = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body,
      signal: AbortSignal.timeout(4000),
    })
    const data = (await response.json()) as { success?: boolean }
    return data.success === true
  } catch (error) {
    // A challenge service we cannot reach must not block a real report.
    logOnce("turnstile-verify", error)
    return true
  }
}

export async function reportArticleErrorAction(input: {
  slug: string
  message: string
  quote?: string | null
  contact?: string | null
  /** Hidden field: a bot fills it, a person never sees it. */
  honeypot?: string | null
  turnstileToken?: string | null
}): Promise<ReportErrorResult> {
  if (input.honeypot) {
    // Silently accepted: telling a bot it was caught only teaches it.
    return { ok: true }
  }

  const slug = String(input.slug ?? "").trim()
  const message = String(input.message ?? "").trim()
  if (!slug) return { ok: false, error: "That article could not be found." }
  if (message.length < 3) return { ok: false, error: "Please say what is wrong." }
  if (message.length > 1000) return { ok: false, error: "Please keep it under 1000 characters." }

  const ip = await currentClientIp()
  if (!ipLimiter.attempt(`error-report-ip:${ip}`, new Date())) {
    return { ok: false, error: "That is a lot of reports in one hour. Try again later." }
  }
  if (!postLimiter.attempt(`error-report-post:${slug}:${ip}`, new Date())) {
    return { ok: false, error: "You have already reported this article. Thank you." }
  }
  if (!(await turnstileOk(input.turnstileToken ?? null, ip))) {
    return { ok: false, error: "The verification did not pass. Please try again." }
  }

  let postId: number | null = null
  try {
    const rows = (await sql`
      SELECT id FROM posts WHERE slug = ${slug}::text LIMIT 1
    `) as { id: number }[]
    postId = rows[0] ? Number(rows[0].id) : null
  } catch (error) {
    // A report about a post we cannot look up is still worth keeping.
    logOnce("error-report-post-id", error)
  }

  const secret = ipHashSecret()
  const ipHash = secret ? createHash("sha256").update(`${secret}:error-report:${ip}`).digest("hex") : null

  const outcome = await createErrorReport({
    postId,
    postSlug: slug,
    quote: input.quote ?? null,
    message,
    contact: input.contact ?? null,
    pageUrl: `/blog/${slug}`,
    ipHash,
  })

  if (!outcome.ok) {
    if (outcome.reason === "missing_table") {
      return { ok: false, error: "Reports are not being collected right now. Please try later." }
    }
    if (outcome.reason === "invalid") return { ok: false, error: "Please say what is wrong." }
    return { ok: false, error: "The report could not be sent. Please try again." }
  }

  return { ok: true }
}

export type AddUpdateActionResult =
  | { ok: true; id: number }
  | { ok: false; error: string }

export async function addPostUpdateAction(input: {
  postId: number
  kind: string
  summary?: string | null
  bodyText: string
  pinned?: boolean
}): Promise<AddUpdateActionResult> {
  const session = await requireAdminSession()

  const kind = (UPDATE_KINDS as string[]).includes(input.kind) ? (input.kind as UpdateKind) : null
  if (!kind) return { ok: false, error: "Choose what kind of entry this is." }

  const text = String(input.bodyText ?? "").trim()
  if (text.length < 3) return { ok: false, error: "Write the entry first." }
  if (text.length > 4000) return { ok: false, error: "Keep the entry under 4000 characters." }

  // The form is plain text; the stored document is the paragraph form of it, so
  // the reader renderer has one shape to handle.
  const bodyJson = {
    type: "doc",
    content: text.split(/\n{2,}/).map((paragraph) => ({
      type: "paragraph",
      content: [{ type: "text", text: paragraph.trim() }],
    })),
  }

  const outcome = await addPostUpdate({
    postId: Number(input.postId),
    kind,
    summary: input.summary ?? null,
    bodyJson,
    createdByType: "admin",
    createdBy: session.email,
    pinned: Boolean(input.pinned),
  })

  if (!outcome.ok) {
    if (outcome.reason === "missing_table") {
      return { ok: false, error: "Run docs/sql/reader-54.sql to enable the updates log." }
    }
    return { ok: false, error: outcome.message ?? "The entry could not be saved." }
  }

  // The article, the listing and the feeds all show the log.
  revalidatePath("/admin/updates")
  try {
    const rows = (await sql`
      SELECT slug FROM posts WHERE id = ${Number(input.postId)}::int LIMIT 1
    `) as { slug: string }[]
    if (rows[0]?.slug) {
      revalidatePath(`/blog/${rows[0].slug}`)
      revalidatePath("/blog")
      revalidatePath("/rss.xml")
    }
  } catch (error) {
    logOnce("post-update-revalidate", error)
  }

  return { ok: true, id: outcome.update.id }
}

export async function editPostUpdateAction(input: {
  id: number
  summary?: string | null
  bodyText: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  await requireAdminSession()

  const text = String(input.bodyText ?? "").trim()
  if (text.length < 3) return { ok: false, error: "The entry cannot be empty." }

  const bodyJson = {
    type: "doc",
    content: text.split(/\n{2,}/).map((paragraph) => ({
      type: "paragraph",
      content: [{ type: "text", text: paragraph.trim() }],
    })),
  }

  const outcome = await editPostUpdate({ id: Number(input.id), summary: input.summary ?? null, bodyJson })
  if (!outcome.ok) {
    if (outcome.reason === "too_late") {
      return { ok: false, error: "This entry is older than ten minutes. Append a new one instead." }
    }
    return { ok: false, error: "The entry could not be changed." }
  }

  revalidatePath("/admin/updates")
  return { ok: true }
}

export async function setReportStatusAction(input: {
  id: number
  status: string
}): Promise<{ ok: true } | { ok: false; error: string }> {
  const session = await requireAdminSession()

  const status = (ERROR_REPORT_STATUSES as string[]).includes(input.status)
    ? (input.status as ErrorReportStatus)
    : null
  if (!status) return { ok: false, error: "Unknown status." }

  const outcome = await setErrorReportStatus({ id: Number(input.id), status, handledBy: session.email })
  if (!outcome.ok) {
    return { ok: false, error: "That report could not be updated." }
  }

  revalidatePath("/admin/reports")
  return { ok: true }
}
