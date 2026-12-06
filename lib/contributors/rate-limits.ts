/**
 * In-process rate limits for the sign-in form.
 *
 * Uses the existing limiter (lib/newsletter/rate-limit.ts), so behaviour and
 * tests match the newsletter's sign-up form: a sliding window held in module
 * memory. On Render each instance keeps its own window, so the real limit is
 * `limit × instances`. That is enough to stop a single client from spamming the
 * magic-link sender and it needs no table.
 *
 * Three windows are enforced, all of them:
 *   - per IP      (a shared NAT still gets a few tries)
 *   - per email   (one inbox cannot be flooded)
 *   - global      (a ceiling on how many links the site can send per hour)
 */

import { createRateLimiter } from "@/lib/newsletter/rate-limit"
import { SIGNIN_RATE_LIMITS } from "./constants"

const HOUR = 60 * 60 * 1000

export const signInIpLimiter = createRateLimiter({ limit: SIGNIN_RATE_LIMITS.perIpPerHour, windowMs: HOUR })
export const signInEmailLimiter = createRateLimiter({
  limit: SIGNIN_RATE_LIMITS.perEmailPerHour,
  windowMs: HOUR,
})
export const signInGlobalLimiter = createRateLimiter({
  limit: SIGNIN_RATE_LIMITS.globalPerHour,
  windowMs: HOUR,
})

/** Token verification attempts per IP per hour (stops guessing magic links). */
export const verifyIpLimiter = createRateLimiter({ limit: 30, windowMs: HOUR })

export type SignInLimitVerdict = { allowed: true } | { allowed: false; scope: "ip" | "email" | "global" }

/**
 * Records an attempt against all three windows. Returns the first scope that
 * refused. An attempt that is refused by one scope is still counted by the
 * others, which is intentional: a burst from one IP also counts globally.
 */
export function recordSignInAttempt(input: { ip: string; email: string; now?: Date }): SignInLimitVerdict {
  const now = input.now ?? new Date()
  const email = input.email.trim().toLowerCase()
  const ipAllowed = signInIpLimiter.attempt(`ip:${input.ip}`, now)
  const emailAllowed = signInEmailLimiter.attempt(`email:${email}`, now)
  const globalAllowed = signInGlobalLimiter.attempt("global", now)
  if (!globalAllowed) return { allowed: false, scope: "global" }
  if (!ipAllowed) return { allowed: false, scope: "ip" }
  if (!emailAllowed) return { allowed: false, scope: "email" }
  return { allowed: true }
}

export function resetSignInRateLimits(): void {
  signInIpLimiter.reset()
  signInEmailLimiter.reset()
  signInGlobalLimiter.reset()
  verifyIpLimiter.reset()
}
