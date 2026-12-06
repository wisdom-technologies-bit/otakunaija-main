/**
 * View-quality rules: pure functions only, so they can be tested with a fake
 * clock and without a database.
 *
 * Privacy: the pipeline never stores a raw IP address or a raw user agent.
 * `visitorHash` = sha256(VIEW_HASH_SECRET + UTC day + ip + UA family) and the
 * day component makes it rotate every midnight UTC. `ipHash` (used to recognise
 * a contributor's own sign-in IP) is a separate, day-independent hash so it can
 * be compared across 30 days, and it also never contains the raw IP.
 */

import { createHash } from "node:crypto"
import { OWN_IP_LOOKBACK_DAYS, QUALIFIED_MIN_DWELL_MS } from "./constants"

export type DisqualificationReason =
  | "bot"
  | "own"
  | "no_interaction"
  | "short_dwell"
  | "rate_limited"
  | "duplicate"

export type ViewSignals = {
  postPublished: boolean
  userAgent: string | null | undefined
  dwellMs: number
  interacted: boolean
  rateLimited: boolean
  /** Signed in as this post's own contributor. */
  isOwnContributor: boolean
  /** Request IP hash matches the contributor's own sign-in IP hash. */
  ipMatchesContributor: boolean
}

export type ViewVerdict = { qualified: boolean; reason: DisqualificationReason | null }

const BOT_PATTERNS: RegExp[] = [
  /bot\b/i,
  /crawl/i,
  /spider/i,
  /slurp/i,
  /headlesschrome/i,
  /phantomjs/i,
  /puppeteer/i,
  /playwright/i,
  /selenium/i,
  /lighthouse/i,
  /pagespeed/i,
  /pingdom/i,
  /uptime/i,
  /monitor/i,
  /curl\//i,
  /wget\//i,
  /python-requests/i,
  /python-urllib/i,
  /go-http-client/i,
  /java\//i,
  /okhttp/i,
  /axios\//i,
  /node-fetch/i,
  /facebookexternalhit/i,
  /whatsapp\//i,
  /telegrambot/i,
  /discordbot/i,
  /embedly/i,
  /preview/i,
  /ahrefs/i,
  /semrush/i,
  /mj12bot/i,
  /dotbot/i,
  /bingpreview/i,
  /yandex/i,
  /baiduspider/i,
  /applebot/i,
]

/** True when the UA is empty or looks like a crawler, headless browser or tool. */
export function isBotUserAgent(userAgent: string | null | undefined): boolean {
  if (!userAgent || !userAgent.trim()) return true
  const ua = userAgent.trim()
  // A real browser always identifies itself as Mozilla/... .
  if (!/^mozilla\/5\.0/i.test(ua)) return true
  return BOT_PATTERNS.some((pattern) => pattern.test(ua))
}

/**
 * A coarse, non-identifying UA family ("chrome/131 on windows"). Two devices on
 * the same IP stay two visitors; a UA string never survives in storage.
 */
export function userAgentFamily(userAgent: string | null | undefined): string {
  const ua = (userAgent ?? "").trim()
  if (!ua) return "unknown"
  const browser =
    /Edg\/(\d+)/i.exec(ua)?.[1] !== undefined
      ? `edge/${/Edg\/(\d+)/i.exec(ua)![1]}`
      : /OPR\/(\d+)/i.exec(ua)?.[1] !== undefined
        ? `opera/${/OPR\/(\d+)/i.exec(ua)![1]}`
        : /Firefox\/(\d+)/i.exec(ua)?.[1] !== undefined
          ? `firefox/${/Firefox\/(\d+)/i.exec(ua)![1]}`
          : /Chrome\/(\d+)/i.exec(ua)?.[1] !== undefined
            ? `chrome/${/Chrome\/(\d+)/i.exec(ua)![1]}`
            : /Version\/(\d+).*Safari/i.exec(ua)?.[1] !== undefined
              ? `safari/${/Version\/(\d+).*Safari/i.exec(ua)![1]}`
              : "other"
  const platform = /Android/i.test(ua)
    ? "android"
    : /iPhone|iPad|iPod/i.test(ua)
      ? "ios"
      : /Windows/i.test(ua)
        ? "windows"
        : /Macintosh|Mac OS X/i.test(ua)
          ? "macos"
          : /Linux/i.test(ua)
            ? "linux"
            : "unknown"
  return `${browser} on ${platform}`
}

/** UTC calendar day as YYYY-MM-DD. */
export function utcDay(now: Date): string {
  return now.toISOString().slice(0, 10)
}

function sha256(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

/**
 * The rotating per-visitor hash. `secret` is VIEW_HASH_SECRET; a missing secret
 * makes the caller skip the pipeline rather than hash with a guessable value.
 */
export function visitorHash(input: {
  secret: string
  day: string
  ip: string
  userAgent: string | null | undefined
}): string {
  return sha256(`${input.secret}:v1:${input.day}:${input.ip}:${userAgentFamily(input.userAgent)}`)
}

/** Stable, day-independent IP hash used only for own-view exclusion. */
export function ipHash(input: { secret: string; ip: string }): string {
  return sha256(`${input.secret}:ip:${input.ip}`)
}

/**
 * Decides whether one beacon counts as a qualified unique view.
 *
 * Order matters: a bot is reported as a bot even if it also had a short dwell,
 * because the editor's report groups by the most fundamental reason.
 */
export function classifyView(signals: ViewSignals, options: { minDwellMs?: number } = {}): ViewVerdict {
  const minDwell = options.minDwellMs ?? QUALIFIED_MIN_DWELL_MS
  if (!signals.postPublished) return { qualified: false, reason: "duplicate" }
  if (isBotUserAgent(signals.userAgent)) return { qualified: false, reason: "bot" }
  if (signals.isOwnContributor || signals.ipMatchesContributor) return { qualified: false, reason: "own" }
  if (!signals.interacted) return { qualified: false, reason: "no_interaction" }
  if (!Number.isFinite(signals.dwellMs) || signals.dwellMs < minDwell) {
    return { qualified: false, reason: "short_dwell" }
  }
  if (signals.rateLimited) return { qualified: false, reason: "rate_limited" }
  return { qualified: true, reason: null }
}

/** True when the own-IP lookback window covers a given sign-in timestamp. */
export function withinOwnIpLookback(signedInAt: Date, now: Date, days = OWN_IP_LOOKBACK_DAYS): boolean {
  const cutoff = now.getTime() - days * 24 * 60 * 60 * 1000
  return signedInAt.getTime() >= cutoff
}
