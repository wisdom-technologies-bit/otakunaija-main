import { NextResponse } from "next/server"
import { cookies, headers } from "next/headers"
import { z } from "zod"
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
 * The post id travels in the body, not the path. `/api/posts/<x>/…` is already
 * taken by the comment routes, which use a `[slug]` segment; adding a second
 * dynamic name at the same level makes Next throw
 * "You cannot use different slug names for the same dynamic path" at runtime.
 *
 * Rate limits are in-process, per IP and per post. They exist to blunt a script,
 * not to police a busy article: one row per visitor per day is enforced by the
 * unique index anyway.
 */

const ipLimiter = createRateLimiter({ limit: VIEW_RATE_LIMIT.perIpPerMinute, windowMs: 60_000 })
const postLimiter = createRateLimiter({ limit: VIEW_RATE_LIMIT.perPostPerMinute, windowMs: 60_000 })

const BodySchema = z.object({
  postId: z.number().int().positive().max(2_147_483_647),
  dwellMs: z.number().finite().nonnegative().max(24 * 60 * 60 * 1000).optional(),
  interacted: z.boolean().optional(),
})

function noContent(): NextResponse {
  return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } })
}

export async function POST(request: Request) {
  try {
    const secret = viewHashSecret()
    // Without the secret the pipeline cannot hash without a guessable value, so
    // it collects nothing rather than collecting something meaningless.
    if (!secret) return noContent()

    let parsed: z.infer<typeof BodySchema>
    try {
      parsed = BodySchema.parse(await request.json())
    } catch {
      return noContent()
    }

    const postId = parsed.postId
    const dwellMs = Math.round(parsed.dwellMs ?? 0)
    const interacted = parsed.interacted === true

    const h = await headers()
    const ip = clientIpFromHeaders((name) => h.get(name))
    const userAgent = h.get("user-agent") ?? ""

    const now = new Date()
    const day = utcDay(now)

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
