import { describe, expect, it } from "vitest"
import {
  classifyView,
  ipHash,
  isBotUserAgent,
  userAgentFamily,
  utcDay,
  visitorHash,
  withinOwnIpLookback,
} from "./view-quality"

const SECRET = "c".repeat(64)
const CHROME =
  "Mozilla/5.0 (Linux; Android 13; Pixel 7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36"

const base = {
  postPublished: true,
  userAgent: CHROME,
  dwellMs: 12_000,
  interacted: true,
  rateLimited: false,
  isOwnContributor: false,
  ipMatchesContributor: false,
}

describe("isBotUserAgent", () => {
  it("accepts a real browser", () => {
    expect(isBotUserAgent(CHROME)).toBe(false)
    expect(isBotUserAgent("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15")).toBe(false)
  })

  it("rejects empty, non-browser and known crawler UAs", () => {
    for (const ua of [
      "",
      null,
      undefined,
      "curl/8.4.0",
      "python-requests/2.31",
      "HeadlessChrome/131.0.0.0",
      "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)",
      "Mozilla/5.0 (compatible; bingbot/2.0)",
      "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 HeadlessChrome/120.0 Safari/537.36",
      "Mozilla/5.0 (compatible; AhrefsBot/7.0)",
      "WhatsApp/2.23",
    ]) {
      expect(isBotUserAgent(ua as string | null | undefined), String(ua)).toBe(true)
    }
  })
})

describe("classifyView", () => {
  it("qualifies a real read", () => {
    expect(classifyView(base)).toEqual({ qualified: true, reason: null })
  })

  it("disqualifies in a stable order", () => {
    expect(classifyView({ ...base, userAgent: "Googlebot", dwellMs: 0, interacted: false })).toEqual({
      qualified: false,
      reason: "bot",
    })
    expect(classifyView({ ...base, isOwnContributor: true, interacted: false })).toEqual({
      qualified: false,
      reason: "own",
    })
    expect(classifyView({ ...base, interacted: false, dwellMs: 0 })).toEqual({
      qualified: false,
      reason: "no_interaction",
    })
    expect(classifyView({ ...base, dwellMs: 9_999 })).toEqual({ qualified: false, reason: "short_dwell" })
    expect(classifyView({ ...base, rateLimited: true })).toEqual({ qualified: false, reason: "rate_limited" })
    expect(classifyView({ ...base, postPublished: false })).toEqual({ qualified: false, reason: "duplicate" })
  })

  it("treats a contributor's own sign-in IP as their own view", () => {
    expect(classifyView({ ...base, ipMatchesContributor: true })).toEqual({ qualified: false, reason: "own" })
  })

  it("accepts exactly the ten second boundary", () => {
    expect(classifyView({ ...base, dwellMs: 10_000 }).qualified).toBe(true)
  })

  it("uses an injected threshold when one is given", () => {
    expect(classifyView({ ...base, dwellMs: 4_000 }, { minDwellMs: 3_000 }).qualified).toBe(true)
  })
})

describe("visitor hash", () => {
  // Fake clock: the hash rotates at UTC midnight, so the day string is the clock.
  const day1 = utcDay(new Date("2026-02-01T23:59:59.000Z"))
  const day2 = utcDay(new Date("2026-02-02T00:00:01.000Z"))

  it("is stable for the same visitor on the same day", () => {
    const a = visitorHash({ secret: SECRET, day: day1, ip: "1.2.3.4", userAgent: CHROME })
    const b = visitorHash({ secret: SECRET, day: day1, ip: "1.2.3.4", userAgent: CHROME })
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
  })

  it("rotates every UTC day", () => {
    const a = visitorHash({ secret: SECRET, day: day1, ip: "1.2.3.4", userAgent: CHROME })
    const b = visitorHash({ secret: SECRET, day: day2, ip: "1.2.3.4", userAgent: CHROME })
    expect(a).not.toBe(b)
    expect(day1).not.toBe(day2)
  })

  it("differs by IP and by UA family, and never contains the raw values", () => {
    const a = visitorHash({ secret: SECRET, day: day1, ip: "1.2.3.4", userAgent: CHROME })
    const b = visitorHash({ secret: SECRET, day: day1, ip: "1.2.3.5", userAgent: CHROME })
    const c = visitorHash({
      secret: SECRET,
      day: day1,
      ip: "1.2.3.4",
      userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36",
    })
    expect(new Set([a, b, c]).size).toBe(3)
    expect(a).not.toContain("1.2.3.4")
  })

  it("keeps the IP hash stable across days so own-view exclusion works", () => {
    const a = ipHash({ secret: SECRET, ip: "1.2.3.4" })
    const b = ipHash({ secret: SECRET, ip: "1.2.3.4" })
    expect(a).toBe(b)
    expect(a).toMatch(/^[0-9a-f]{64}$/)
    expect(a).not.toContain("1.2.3.4")
  })
})

describe("userAgentFamily", () => {
  it("reduces a UA to browser and platform", () => {
    expect(userAgentFamily(CHROME)).toBe("chrome/131 on android")
    expect(userAgentFamily("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Edg/131.0 Safari/537.36")).toBe(
      "edge/131 on windows",
    )
    expect(userAgentFamily("")).toBe("unknown")
  })
})

describe("withinOwnIpLookback", () => {
  it("covers 30 days and no more", () => {
    const now = new Date("2026-03-01T12:00:00.000Z")
    expect(withinOwnIpLookback(new Date("2026-02-15T12:00:00.000Z"), now)).toBe(true)
    expect(withinOwnIpLookback(new Date("2026-01-01T12:00:00.000Z"), now)).toBe(false)
  })
})
