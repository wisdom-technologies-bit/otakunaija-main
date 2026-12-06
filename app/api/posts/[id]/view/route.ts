import { NextResponse } from "next/server"
import { cookies, headers } from "next/headers"
import { CONTRIBUTOR_COOKIE, verifyContributorSessionToken } from "@/lib/contributors/auth"
import {
  findViewEvent,
  getPostForView,
  recordViewEvent,
} from "@/lib/contributors/view-events"
import { recentContributorIpHashes } from "@/lib/contributors/repo"
import {
  classifyView,
  ipHash,
  utcDay,
  visitorHash,
  type DisqualificationReason,
} from "@/lib/contributors/view-quality"
import { clientIpFromHeaders, ipHashSecret, viewHashSecret } from "@/lib/contributors/request"
import { OWN_IP_LOOKBACK_DAYS, VIEW_RATE_LIMIT } from "@/lib/contributors/constants"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * The qualified-view beacon.
 *
 * Tiny, cookie-free in what it STORES, and silent: it always answers 204 and
 * never tells the caller why a view was rejected. It reads the contributor
 * cookie only to recognise a post's own author (nothing is stored from it).
 *
 * Rate limits are in-process, per IP and per post. They exist to blunt a script,
 * not to police a busy article: one row per visitor per day is enforced by the
 * unique index anyway.
 */

const ipLimiter = createRateLimiter({ limit: VIEW_RATE_LIMIT.perIpPerMinute, windowMs: 60_000 })
const postLimiter = createRateLimiter({ limit: VIEW_RATE_LIMIT.perPostPerMinute, windowMs: 60_000 })

function noContent(): NextResponse {
  return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } })
}

export async function POST(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params
    const postId = Number(id)
    if (!Number.isInteger(postId) || postId <= 0) return noContent()

    const secret = viewHashSecret()
    // Without the secret the pipeline cannot hash without a guessable value, so
    // it collects nothing rather than collecting something meaningless.
    if (!secret) return noContent()

    const h = await headers()
    const ip = clientIpFromHeaders((name) => h.get(name))
    const userAgent = h.get("user-agent") ?? ""

    const now = new Date()
    const day = utcDay(now)

    let body: { dwellMs?: unknown; interacted?: unknown } = {}
    try {
      body = (await request.json()) as typeof body
    } catch {
      body = {}
    }
    const dwellMs = typeof body.dwellMs === "number" && Number.isFinite(body.dwellMs) ? Math.max(0, body.dwellMs) : 0
    const interacted = body.interacted === true

    const post = await getPostForView(postId)
    if (!post) return noContent()

    // --- own-view exclusion -------------------------------------------------
    let isOwnContributor = false
    if (post.contributor_id) {
      const store = await cookies()
      const session = await verifyContributorSessionToken(store.get(CONTRIBUTOR_COOKIE)?.value)
      if (session && session.cid === post.contributor_id) isOwnContributor = true

      if (!isOwnContributor) {
        const ipSecret = ipHashSecret()
        if (ipSecret) {
          const hash = ipHash({ secret: ipSecret, ip })
          const recent = await recentContributorIpHashes(post.contributor_id, OWN_IP_LOOKBACK_DAYS)
          if (recent.includes(hash)) isOwnContributor = true
        }
      }
    }

    const rateLimited = !ipLimiter.attempt(`view:ip:${ip}`, now) || !postLimiter.attempt(`view:post:${postId}`, now)

    const hash = visitorHash({ secret, day, ip, userAgent })
    const existing = await findViewEvent(postId, day, hash)
    if (existing?.qualified) return noContent()

    const verdict = classifyView({
      postPublished: true,
      userAgent,
      dwellMs,
      interacted,
      rateLimited,
      isOwnContributor,
      ipMatchesContributor: false,
    })

    const reason: DisqualificationReason | null =
      !verdict.qualified && existing ? "duplicate" : verdict.reason

    await recordViewEvent({
      postId,
      day,
      visitorHash: hash,
      qualified: verdict.qualified,
      dwellMs,
      reason,
    })

    return noContent()
  } catch {
    // Never surface an error: the beacon is best-effort.
    return noContent()
  }
}
