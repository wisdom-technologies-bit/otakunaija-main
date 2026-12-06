/**
 * Small request helpers shared by the contributor server actions and route
 * handlers. Nothing here stores anything.
 */

import { headers } from "next/headers"

/**
 * The client IP, as reported by the platform's proxy.
 *
 * Render (like most hosts) sets x-forwarded-for; the left-most entry is the
 * client. Falls back to x-real-ip and then to "unknown". The value is only ever
 * hashed, never stored or logged.
 */
export function clientIpFromHeaders(get: (name: string) => string | null | undefined): string {
  const forwarded = get("x-forwarded-for")
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim()
    if (first) return first
  }
  const real = get("x-real-ip")
  if (real && real.trim()) return real.trim()
  const cf = get("cf-connecting-ip")
  if (cf && cf.trim()) return cf.trim()
  return "unknown"
}

export async function currentClientIp(): Promise<string> {
  const h = await headers()
  return clientIpFromHeaders((name) => h.get(name))
}

export function userAgentFrom(get: (name: string) => string | null | undefined): string {
  return get("user-agent") ?? ""
}

/** VIEW_HASH_SECRET, or null when it is missing/short. */
export function viewHashSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = (env.VIEW_HASH_SECRET ?? "").trim()
  if (!raw || raw.length < 32) return null
  return raw
}

/**
 * The secret used to hash IPs. Prefers VIEW_HASH_SECRET (the view pipeline's
 * secret) and falls back to CONTRIBUTOR_SESSION_SECRET so sign-in IP hashes can
 * still be recorded before VIEW_HASH_SECRET is set. Returns null when neither is
 * usable, in which case no IP hash is stored at all.
 */
export function ipHashSecret(env: NodeJS.ProcessEnv = process.env): string | null {
  const view = (env.VIEW_HASH_SECRET ?? "").trim()
  if (view.length >= 32) return view
  const session = (env.CONTRIBUTOR_SESSION_SECRET ?? "").trim()
  if (session.length >= 32) return session
  return null
}
