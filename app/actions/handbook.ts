"use server"

/**
 * Handbook server actions.
 *
 * Three callers, three different guards:
 *   - saveHandbookPageAction   admin only (the editor at /admin/studio/handbook)
 *   - submitHandbookFeedbackAction  public, rate limited by IP, plain text only
 *   - markOnboardedAction      the signed-in contributor's own row
 *
 * Every export is an async function ("use server" modules may export nothing
 * else), and every guard runs INSIDE the action, not only in the page that
 * renders the form: an action is a public endpoint.
 */

import { revalidatePath } from "next/cache"
import { createHash } from "node:crypto"
import { requireAdminSession, requireContributorForAction } from "@/lib/contributors/session"
import { currentClientIp, ipHashSecret } from "@/lib/contributors/request"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"
import { recordHandbookFeedback, saveHandbookPage, handbookAvailable } from "@/lib/contributors/handbook"
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"

const HOUR = 60 * 60 * 1000

/** Five answers per IP per hour: enough for a reader working through the handbook. */
const feedbackLimiter = createRateLimiter({ limit: 5, windowMs: HOUR })

export type HandbookFeedbackResult = { ok: true } | { ok: false; error: string }

export async function submitHandbookFeedbackAction(input: {
  pageSlug: string
  helpful: boolean
  note?: string
}): Promise<HandbookFeedbackResult> {
  const slug = String(input.pageSlug ?? "").trim()
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug)) return { ok: false, error: "Unknown page." }

  const note = String(input.note ?? "").trim()
  if (note.length > 500) return { ok: false, error: "Please keep the note under 500 characters." }

  const ip = await currentClientIp()
  if (!feedbackLimiter.attempt(`handbook:${ip}`, new Date())) {
    return { ok: false, error: "You have sent several answers already. Thank you, that is plenty." }
  }

  const secret = ipHashSecret()
  const ipHash = secret ? createHash("sha256").update(`${secret}:handbook:${ip}`).digest("hex") : null

  const stored = await recordHandbookFeedback({
    pageSlug: slug,
    helpful: Boolean(input.helpful),
    note,
    ipHash,
  })
  if (!stored) return { ok: false, error: "That could not be saved just now." }
  return { ok: true }
}

export type SaveHandbookResult = { ok: true; slug: string } | { ok: false; error: string }

export async function saveHandbookPageAction(input: {
  slug: string
  title: string
  bodyJson: unknown
  sortOrder: number
  published: boolean
}): Promise<SaveHandbookResult> {
  const session = await requireAdminSession()
  const result = await saveHandbookPage({
    slug: input.slug,
    title: input.title,
    bodyJson: input.bodyJson,
    sortOrder: Number.isFinite(input.sortOrder) ? Math.trunc(input.sortOrder) : 0,
    published: Boolean(input.published),
    editorEmail: session.email,
  })
  if (!result.ok) {
    return {
      ok: false,
      error:
        result.reason === "unavailable"
          ? "The handbook tables are not installed yet. Run docs/sql/reader-54.sql."
          : (result.message ?? "The page could not be saved."),
    }
  }
  revalidatePath("/contributors/handbook")
  revalidatePath("/contributor/help")
  revalidatePath("/admin/studio/handbook")
  return { ok: true, slug: result.page.slug }
}

/** Stores the first-run tour completion on the contributor row, not localStorage. */
export async function markOnboardedAction(): Promise<{ ok: boolean }> {
  const contributor = await requireContributorForAction()
  try {
    await sql`
      UPDATE contributors
         SET onboarded_at = COALESCE(onboarded_at, now())
       WHERE id = ${contributor.id}::int
    `
    revalidatePath("/contributor")
    return { ok: true }
  } catch (error) {
    logOnce("onboarding", error)
    return { ok: false }
  }
}

/** Replaying the tour clears the stored completion so it shows again. */
export async function resetOnboardedAction(): Promise<{ ok: boolean }> {
  const contributor = await requireContributorForAction()
  try {
    await sql`UPDATE contributors SET onboarded_at = NULL WHERE id = ${contributor.id}::int`
    revalidatePath("/contributor")
    return { ok: true }
  } catch (error) {
    logOnce("onboarding-reset", error)
    return { ok: false }
  }
}

export async function handbookReadyAction(): Promise<{ ok: boolean }> {
  return { ok: await handbookAvailable() }
}

/**
 * Admin: insert any seed page whose slug is missing.
 *
 * Safe to press at any time. An existing page is never overwritten, so an
 * editor's rewrite of section 7 survives a re-seed.
 */
export async function seedHandbookAction(): Promise<{ ok: boolean; inserted: number; error?: string }> {
  await requireAdminSession()
  const { ensureHandbookSeeded } = await import("@/lib/contributors/handbook")
  try {
    const inserted = await ensureHandbookSeeded()
    revalidatePath("/admin/studio/handbook")
    revalidatePath("/contributors/handbook")
    revalidatePath("/contributor/help")
    return { ok: true, inserted }
  } catch (error) {
    logOnce("handbook-seed-action", error)
    return { ok: false, inserted: 0, error: "The handbook could not be seeded." }
  }
}
