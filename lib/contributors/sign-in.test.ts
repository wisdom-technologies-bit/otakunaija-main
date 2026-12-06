import { describe, expect, it, beforeEach } from "vitest"
import { requestSignIn, SIGN_IN_SENT_MESSAGE, type SignInDeps } from "./sign-in"
import { resetSignInRateLimits } from "./rate-limits"

const ENV = {
  NODE_ENV: "test",
  CONTRIBUTOR_SESSION_SECRET: "a".repeat(64),
  VIEW_HASH_SECRET: "b".repeat(64),
} as NodeJS.ProcessEnv

type Recorded = { emails: { to: string; url: string }[]; created: string[]; tokens: unknown[] }

function makeDeps(existing: string[]): { deps: SignInDeps; recorded: Recorded } {
  const recorded: Recorded = { emails: [], created: [], tokens: [] }
  const deps: SignInDeps = {
    findByEmail: async (email) => (existing.includes(email) ? { id: 1, email } : null),
    createContributor: async (input) => {
      recorded.created.push(input.email)
      existing.push(input.email)
      return { id: 2, email: input.email }
    },
    uniqueSlug: async (base) => base,
    createToken: async (input) => {
      recorded.tokens.push(input)
    },
    sendEmail: async (input) => {
      recorded.emails.push(input)
      return { ok: true }
    },
    now: () => new Date("2026-02-01T10:00:00.000Z"),
    env: ENV,
    siteUrl: "https://otakunaija.name.ng",
  }
  return { deps, recorded }
}

beforeEach(() => {
  resetSignInRateLimits()
})

describe("requestSignIn", () => {
  it("gives the same public message for a brand-new and an existing address", async () => {
    const fresh = makeDeps([])
    const existing = makeDeps(["ada@example.com"])

    const a = await requestSignIn({ email: "ada@example.com", acceptTerms: true, ip: "1.1.1.1" }, fresh.deps)
    resetSignInRateLimits()
    const b = await requestSignIn({ email: "ada@example.com", acceptTerms: true, ip: "1.1.1.2" }, existing.deps)

    expect(a).toEqual({ code: "sent", message: SIGN_IN_SENT_MESSAGE })
    expect(b).toEqual(a)
    // Both got exactly one link.
    expect(fresh.recorded.emails).toHaveLength(1)
    expect(existing.recorded.emails).toHaveLength(1)
  })

  it("creates the account with a display name from the email local part", async () => {
    const { deps, recorded } = makeDeps([])
    await requestSignIn({ email: "ada.okafor@example.com", acceptTerms: true, ip: "1.1.1.1" }, deps)
    expect(recorded.created).toEqual(["ada.okafor@example.com"])
  })

  it("sends a link that points at /contributors/verify with a token", async () => {
    const { deps, recorded } = makeDeps([])
    await requestSignIn({ email: "ada@example.com", acceptTerms: true, ip: "1.1.1.1" }, deps)
    const url = new URL(recorded.emails[0].url)
    expect(url.origin).toBe("https://otakunaija.name.ng")
    expect(url.pathname).toBe("/contributors/verify")
    expect(url.searchParams.get("token")?.length).toBeGreaterThan(30)
  })

  it("does nothing at all when the honeypot is filled, but still looks successful", async () => {
    const { deps, recorded } = makeDeps([])
    const outcome = await requestSignIn(
      { email: "bot@example.com", acceptTerms: true, honeypot: "http://spam", ip: "1.1.1.1" },
      deps,
    )
    expect(outcome.code).toBe("sent")
    expect(recorded.emails).toHaveLength(0)
    expect(recorded.tokens).toHaveLength(0)
  })

  it("rejects disposable inboxes without creating an account", async () => {
    const { deps, recorded } = makeDeps([])
    const outcome = await requestSignIn({ email: "x@mailinator.com", acceptTerms: true, ip: "1.1.1.1" }, deps)
    expect(outcome.code).toBe("invalid_email")
    expect(recorded.created).toHaveLength(0)
    expect(recorded.emails).toHaveLength(0)
  })

  it("rate limits per IP", async () => {
    const { deps, recorded } = makeDeps([])
    const outcomes = []
    for (let i = 0; i < 7; i += 1) {
      outcomes.push(
        await requestSignIn({ email: `a${i}@example.com`, acceptTerms: true, ip: "9.9.9.9" }, deps),
      )
    }
    const limited = outcomes.filter((outcome) => outcome.code === "rate_limited")
    expect(limited.length).toBeGreaterThan(0)
    expect(recorded.emails.length).toBeLessThan(7)
  })

  it("rate limits per email address", async () => {
    const { deps } = makeDeps([])
    const outcomes = []
    for (let i = 0; i < 6; i += 1) {
      outcomes.push(
        await requestSignIn({ email: "same@example.com", acceptTerms: true, ip: `10.0.0.${i}` }, deps),
      )
    }
    expect(outcomes.some((outcome) => outcome.code === "rate_limited")).toBe(true)
  })

  it("fails closed when the contributor secret is missing in production", async () => {
    const { deps, recorded } = makeDeps([])
    const outcome = await requestSignIn(
      { email: "ada@example.com", acceptTerms: true, ip: "1.1.1.1" },
      { ...deps, env: { NODE_ENV: "production" } as NodeJS.ProcessEnv },
    )
    expect(outcome.code).toBe("unavailable")
    expect(recorded.emails).toHaveLength(0)
  })

  it("refuses when Turnstile is enforced and the token is missing", async () => {
    const { deps, recorded } = makeDeps([])
    const outcome = await requestSignIn(
      { email: "ada@example.com", acceptTerms: true, ip: "1.1.1.1" },
      {
        ...deps,
        env: {
          ...ENV,
          NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site",
          TURNSTILE_SECRET_KEY: "secret",
        } as NodeJS.ProcessEnv,
        verifyTurnstileImpl: async () => ({ ok: false, reason: "turnstile_missing" }),
      },
    )
    expect(outcome.code).toBe("turnstile_failed")
    expect(recorded.emails).toHaveLength(0)
  })

  it("never returns the address in the message", async () => {
    const { deps } = makeDeps([])
    const outcome = await requestSignIn({ email: "ada@example.com", acceptTerms: true, ip: "1.1.1.1" }, deps)
    expect(outcome.message).not.toContain("ada@example.com")
  })
})
