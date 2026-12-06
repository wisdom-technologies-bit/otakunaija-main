import { afterEach, beforeEach, describe, expect, it } from "vitest"
import {
  contributorSessionSecret,
  createContributorSessionToken,
  generateMagicLinkToken,
  hashMagicLinkToken,
  safeHashEquals,
  verifyContributorSessionToken,
} from "./auth"
import { createSessionToken, verifySessionToken } from "@/lib/auth"

const HEX_64 = "a".repeat(64)
const OTHER_HEX_64 = "b".repeat(64)

describe("contributorSessionSecret", () => {
  it("accepts 64 hex characters", () => {
    expect(contributorSessionSecret({ CONTRIBUTOR_SESSION_SECRET: HEX_64 } as unknown as unknown as NodeJS.ProcessEnv)).toEqual({
      ok: true,
      secret: HEX_64,
    })
  })

  it("fails closed in production when the secret is missing", () => {
    expect(
      contributorSessionSecret({ NODE_ENV: "production" } as unknown as unknown as NodeJS.ProcessEnv),
    ).toEqual({ ok: false, reason: "missing" })
  })

  it("fails closed in every environment when the secret is malformed", () => {
    expect(
      contributorSessionSecret({ NODE_ENV: "development", CONTRIBUTOR_SESSION_SECRET: "short" } as unknown as unknown as NodeJS.ProcessEnv),
    ).toEqual({ ok: false, reason: "malformed" })
    expect(
      contributorSessionSecret({
        NODE_ENV: "production",
        CONTRIBUTOR_SESSION_SECRET: "z".repeat(64),
      } as unknown as unknown as NodeJS.ProcessEnv),
    ).toEqual({ ok: false, reason: "malformed" })
  })

  it("allows a documented dev fallback outside production only", () => {
    const result = contributorSessionSecret({ NODE_ENV: "development" } as unknown as unknown as NodeJS.ProcessEnv)
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.secret).toContain("dev")
  })
})

describe("contributor session token", () => {
  const env = { CONTRIBUTOR_SESSION_SECRET: HEX_64 } as unknown as NodeJS.ProcessEnv

  it("round-trips and carries id + session version", async () => {
    const created = await createContributorSessionToken(42, 3, { env, now: 1_000 })
    expect(created.ok).toBe(true)
    if (!created.ok) return
    const verified = await verifyContributorSessionToken(created.token, { env, now: 2_000 })
    expect(verified).toMatchObject({ cid: 42, sv: 3 })
  })

  it("rejects a tampered payload and a tampered signature", async () => {
    const created = await createContributorSessionToken(42, 3, { env })
    if (!created.ok) throw new Error("token not created")
    const [payload, sig] = created.token.split(".")
    expect(await verifyContributorSessionToken(`${payload}x.${sig}`, { env })).toBeNull()
    expect(await verifyContributorSessionToken(`${payload}.${sig.slice(0, -2)}aa`, { env })).toBeNull()
  })

  it("rejects an expired token", async () => {
    const created = await createContributorSessionToken(42, 1, { env, now: 0, ttlDays: 1 })
    if (!created.ok) throw new Error("token not created")
    const later = 2 * 24 * 60 * 60 * 1000
    expect(await verifyContributorSessionToken(created.token, { env, now: later })).toBeNull()
  })

  it("rejects a token signed with a different secret", async () => {
    const created = await createContributorSessionToken(42, 1, { env })
    if (!created.ok) throw new Error("token not created")
    expect(
      await verifyContributorSessionToken(created.token, {
        env: { CONTRIBUTOR_SESSION_SECRET: OTHER_HEX_64 } as unknown as NodeJS.ProcessEnv,
      }),
    ).toBeNull()
  })

  it("refuses to create a token when production has no secret", async () => {
    const created = await createContributorSessionToken(42, 1, {
      env: { NODE_ENV: "production" } as unknown as NodeJS.ProcessEnv,
    })
    expect(created).toEqual({ ok: false, reason: "missing" })
  })
})

describe("admin and contributor sessions are not interchangeable", () => {
  const originalSessionSecret = process.env.SESSION_SECRET
  const originalNodeEnv = process.env.NODE_ENV

  const mutableEnv = process.env as Record<string, string | undefined>

  beforeEach(() => {
    mutableEnv.SESSION_SECRET = "admin-secret-for-tests"
    mutableEnv.NODE_ENV = "test"
  })

  afterEach(() => {
    if (originalSessionSecret === undefined) delete mutableEnv.SESSION_SECRET
    else mutableEnv.SESSION_SECRET = originalSessionSecret
    if (originalNodeEnv === undefined) delete mutableEnv.NODE_ENV
    else mutableEnv.NODE_ENV = originalNodeEnv
  })

  it("does not accept a contributor cookie as an admin session", async () => {
    const contributorEnv = { CONTRIBUTOR_SESSION_SECRET: HEX_64 } as unknown as NodeJS.ProcessEnv
    const created = await createContributorSessionToken(7, 1, { env: contributorEnv })
    if (!created.ok) throw new Error("token not created")

    // Even if the two secrets were identical, the payload shape differs.
    expect(await verifySessionToken(created.token)).toBeNull()
  })

  it("does not accept an admin cookie as a contributor session", async () => {
    const adminToken = await createSessionToken("support@otakunaija.name.ng")
    expect(
      await verifyContributorSessionToken(adminToken, {
        env: { CONTRIBUTOR_SESSION_SECRET: HEX_64 } as unknown as NodeJS.ProcessEnv,
      }),
    ).toBeNull()
  })

  it("does not accept a contributor token even when it is signed with the admin secret", async () => {
    // Craft a token whose HMAC would verify under SESSION_SECRET but whose
    // payload is a contributor payload: the `typ` check must still reject it.
    const mutable = process.env as Record<string, string | undefined>
    const previous = mutable.SESSION_SECRET
    mutable.SESSION_SECRET = HEX_64
    try {
      const env = { CONTRIBUTOR_SESSION_SECRET: HEX_64 } as unknown as NodeJS.ProcessEnv
      const created = await createContributorSessionToken(9, 1, { env })
      if (!created.ok) throw new Error("token not created")
      // Same key, same HMAC, but the payload has no `email`: still refused.
      expect(await verifySessionToken(created.token)).toBeNull()
    } finally {
      mutable.SESSION_SECRET = previous
    }
  })
})

describe("magic link tokens", () => {
  it("generates 32 random bytes and stores only a sha256", () => {
    const a = generateMagicLinkToken()
    const b = generateMagicLinkToken()
    expect(a).not.toEqual(b)
    expect(a.length).toBeGreaterThanOrEqual(43)
    const hash = hashMagicLinkToken(a)
    expect(hash).toMatch(/^[0-9a-f]{64}$/)
    expect(hash).not.toContain(a)
  })

  it("compares hashes in constant time and rejects malformed input", () => {
    const hash = hashMagicLinkToken("token")
    expect(safeHashEquals(hash, hash)).toBe(true)
    expect(safeHashEquals(hash, hashMagicLinkToken("other"))).toBe(false)
    expect(safeHashEquals("nope", hash)).toBe(false)
    expect(safeHashEquals(hash, "")).toBe(false)
  })
})
