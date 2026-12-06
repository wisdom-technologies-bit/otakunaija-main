/**
 * The sign-in request flow, as a pure-ish function with injected effects.
 *
 * Keeping it out of the server action means the no-enumeration guarantee can be
 * tested directly: whatever the outcome for a brand-new address, an existing
 * address gets exactly the same public message, and the same amount of work is
 * attempted.
 */

import { createHash } from "node:crypto"
import {
  contributorAuthAvailable,
  contributorSessionSecret,
  generateMagicLinkToken,
  hashMagicLinkToken,
} from "./auth"
import { MAGIC_LINK_TTL_MS } from "./constants"
import { ipHashSecret } from "./request"
import { recordSignInAttempt } from "./rate-limits"
import { verifyTurnstile } from "./turnstile"
import { displayNameFromEmail, isDisposableEmail, isValidEmail, normaliseEmail, slugify } from "./validation"

export type SignInOutcomeCode =
  | "sent"
  | "rate_limited"
  | "unavailable"
  | "turnstile_failed"
  | "invalid_email"

export type SignInOutcome = { code: SignInOutcomeCode; message: string }

/**
 * The single public message for every accepted request. It says nothing about
 * whether the address already had an account.
 */
export const SIGN_IN_SENT_MESSAGE =
  "If that address can be used, a sign-in link is on its way. The link works once and expires in 15 minutes."

const RATE_LIMITED_MESSAGE = "Too many sign-in attempts. Please try again in a few minutes."
const UNAVAILABLE_MESSAGE = "Sign-in is temporarily unavailable. Please try again later."

export type SignInDeps = {
  findByEmail: (email: string) => Promise<{ id: number; email: string } | null>
  createContributor: (input: {
    email: string
    displayName: string
    slug: string
  }) => Promise<{ id: number; email: string }>
  uniqueSlug: (base: string) => Promise<string>
  createToken: (input: {
    contributorId: number
    email: string
    tokenHash: string
    expiresAt: Date
    ipHash: string | null
  }) => Promise<void>
  sendEmail: (input: { to: string; url: string }) => Promise<{ ok: boolean; skipped?: boolean; reason?: string }>
  now?: () => Date
  env?: NodeJS.ProcessEnv
  siteUrl?: string
  /** Injected so tests can force the honeypot / turnstile paths. */
  verifyTurnstileImpl?: typeof verifyTurnstile
}

export async function requestSignIn(
  input: {
    email: string
    acceptTerms: boolean
    honeypot?: string
    turnstileToken?: string
    ip: string
  },
  deps: SignInDeps,
): Promise<SignInOutcome> {
  const env = deps.env ?? process.env
  const now = deps.now?.() ?? new Date()

  if (!contributorAuthAvailable(env)) {
    return { code: "unavailable", message: UNAVAILABLE_MESSAGE }
  }

  // Honeypot: a bot fills every field. Behave exactly like a success so the bot
  // learns nothing, and send nothing.
  if ((input.honeypot ?? "").trim().length > 0) {
    return { code: "sent", message: SIGN_IN_SENT_MESSAGE }
  }

  const email = normaliseEmail(input.email)
  if (!isValidEmail(email) || isDisposableEmail(email)) {
    return { code: "invalid_email", message: "Enter a valid, permanent email address." }
  }

  const limited = recordSignInAttempt({ ip: input.ip, email, now })
  if (!limited.allowed) {
    return { code: "rate_limited", message: RATE_LIMITED_MESSAGE }
  }

  const turnstile = await (deps.verifyTurnstileImpl ?? verifyTurnstile)(input.turnstileToken, input.ip, env)
  if (!turnstile.ok) {
    return { code: "turnstile_failed", message: "Please complete the verification and try again." }
  }

  // From here on every branch returns SIGN_IN_SENT_MESSAGE.
  const existing = await deps.findByEmail(email)
  let contributorId: number
  if (existing) {
    contributorId = existing.id
  } else {
    const displayName = displayNameFromEmail(email)
    const slug = await deps.uniqueSlug(slugify(displayName) || "contributor")
    const created = await deps.createContributor({ email, displayName, slug })
    contributorId = created.id
  }

  const token = generateMagicLinkToken()
  const tokenHash = hashMagicLinkToken(token)
  const ipSecret = ipHashSecret(env)
  const ipHash = ipSecret ? createHash("sha256").update(`${ipSecret}:ip:${input.ip}`).digest("hex") : null

  await deps.createToken({
    contributorId,
    email,
    tokenHash,
    expiresAt: new Date(now.getTime() + MAGIC_LINK_TTL_MS),
    ipHash,
  })

  const siteUrl = (deps.siteUrl ?? "https://otakunaija.name.ng").replace(/\/+$/, "")
  const url = `${siteUrl}/contributors/verify?token=${encodeURIComponent(token)}`
  await deps.sendEmail({ to: email, url })

  return { code: "sent", message: SIGN_IN_SENT_MESSAGE }
}

/** Exposed for the session guard's own logging-free diagnostics. */
export function contributorSecretState(env: NodeJS.ProcessEnv = process.env): "ok" | "missing" | "malformed" {
  const result = contributorSessionSecret(env)
  return result.ok ? "ok" : result.reason
}
