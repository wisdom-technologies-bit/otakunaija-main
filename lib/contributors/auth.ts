/**
 * Contributor session cookies.
 *
 * Completely separate from the admin session in lib/auth.ts:
 *   - a different cookie name (`otakunaija_contributor` vs `otakunaija_session`)
 *   - a different secret (`CONTRIBUTOR_SESSION_SECRET` vs `SESSION_SECRET`)
 *   - a different payload shape (`typ: "contributor"` + contributor id +
 *     session version, and no email at all)
 *
 * The two verifiers therefore cannot accept each other's tokens: the admin
 * verifier requires a string `email` and the contributor verifier requires
 * `typ === "contributor"` and a numeric `cid`. Both are signed with a secret the
 * other one does not know. Tests in
 * lib/contributors/auth.test.ts assert this in both directions.
 *
 * FAIL CLOSED: if CONTRIBUTOR_SESSION_SECRET is missing or malformed in
 * production, no contributor session can be created or verified. Sign-in shows
 * "sign-in is temporarily unavailable" instead of falling back to a guessable
 * default.
 */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto"
import {
  CONTRIBUTOR_COOKIE,
  CONTRIBUTOR_SESSION_TTL_DAYS,
  MAGIC_LINK_TTL_MS,
} from "./constants"

export { CONTRIBUTOR_COOKIE, CONTRIBUTOR_SESSION_TTL_DAYS, MAGIC_LINK_TTL_MS }

/** Only used outside production, and it is obviously not a production secret. */
const DEV_FALLBACK_SECRET = "otakunaija-contributor-dev-secret-not-for-production"

export type SecretResult =
  | { ok: true; secret: string }
  | { ok: false; reason: "missing" | "malformed" }

/**
 * Reads and validates CONTRIBUTOR_SESSION_SECRET.
 *
 * Requirement: hex, at least 32 bytes (64 hex characters).
 * - missing + production  -> fail closed
 * - missing + not production -> fixed dev secret (documented in .env.example)
 * - present but malformed -> fail closed in every environment: silently
 *   swapping a mistyped secret for a weaker one is how outages become incidents.
 */
export function contributorSessionSecret(env: NodeJS.ProcessEnv = process.env): SecretResult {
  const raw = (env.CONTRIBUTOR_SESSION_SECRET ?? "").trim()
  if (!raw) {
    if (env.NODE_ENV === "production") return { ok: false, reason: "missing" }
    return { ok: true, secret: DEV_FALLBACK_SECRET }
  }
  if (!/^[0-9a-fA-F]+$/.test(raw) || raw.length < 64 || raw.length % 2 !== 0) {
    return { ok: false, reason: "malformed" }
  }
  return { ok: true, secret: raw.toLowerCase() }
}

export function contributorAuthAvailable(env: NodeJS.ProcessEnv = process.env): boolean {
  return contributorSessionSecret(env).ok
}

export type ContributorSession = {
  /** contributors.id */
  cid: number
  /** contributors.session_version at the time the cookie was signed */
  sv: number
  /** epoch ms */
  exp: number
}

function b64UrlEncode(bytes: Uint8Array): string {
  let str = ""
  for (let i = 0; i < bytes.length; i++) str += String.fromCharCode(bytes[i])
  return btoa(str).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

function b64UrlDecode(s: string): Uint8Array {
  s = s.replace(/-/g, "+").replace(/_/g, "/")
  while (s.length % 4) s += "="
  const str = atob(s)
  const bytes = new Uint8Array(str.length)
  for (let i = 0; i < str.length; i++) bytes[i] = str.charCodeAt(i)
  return bytes
}

async function hmacKey(secret: string) {
  return crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"],
  )
}

async function sign(payload: string, secret: string): Promise<Uint8Array> {
  const key = await hmacKey(secret)
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(payload))
  return new Uint8Array(sig)
}

export type CreateContributorTokenResult =
  | { ok: true; token: string }
  | { ok: false; reason: "missing" | "malformed" }

/**
 * Signs a contributor session. Refuses (rather than throwing) when the secret
 * is unusable, so the caller can show a friendly "unavailable" state.
 */
export async function createContributorSessionToken(
  contributorId: number,
  sessionVersion: number,
  options: { ttlDays?: number; now?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<CreateContributorTokenResult> {
  const secret = contributorSessionSecret(options.env)
  if (!secret.ok) return { ok: false, reason: secret.reason }
  const ttlDays = options.ttlDays ?? CONTRIBUTOR_SESSION_TTL_DAYS
  const exp = (options.now ?? Date.now()) + ttlDays * 24 * 60 * 60 * 1000
  const body: ContributorSession & { typ: "contributor"; v: 1 } = {
    typ: "contributor",
    v: 1,
    cid: contributorId,
    sv: sessionVersion,
    exp,
  }
  const payload = b64UrlEncode(new TextEncoder().encode(JSON.stringify(body)))
  const sig = await sign(payload, secret.secret)
  return { ok: true, token: `${payload}.${b64UrlEncode(sig)}` }
}

/**
 * Verifies a contributor session token's signature and expiry.
 * It does NOT check the database: the caller must compare `sv` with the
 * contributor's current `session_version` and check `status` (see
 * lib/contributors/session.ts), which is what makes "sign out everywhere" and
 * suspension take effect on the next request.
 */
export async function verifyContributorSessionToken(
  token: string | null | undefined,
  options: { now?: number; env?: NodeJS.ProcessEnv } = {},
): Promise<ContributorSession | null> {
  if (!token) return null
  const secret = contributorSessionSecret(options.env)
  if (!secret.ok) return null
  const parts = token.split(".")
  if (parts.length !== 2) return null
  const [payload, sig] = parts
  if (!payload || !sig) return null

  let sigBytes: Uint8Array
  try {
    sigBytes = b64UrlDecode(sig)
  } catch {
    return null
  }

  let valid = false
  try {
    const key = await hmacKey(secret.secret)
    valid = await crypto.subtle.verify(
      "HMAC",
      key,
      sigBytes as unknown as BufferSource,
      new TextEncoder().encode(payload),
    )
  } catch {
    return null
  }
  if (!valid) return null

  try {
    const data = JSON.parse(new TextDecoder().decode(b64UrlDecode(payload))) as Record<string, unknown>
    // Reject an admin token (or anything else) even if it somehow carried a
    // valid signature from this secret.
    if (data.typ !== "contributor") return null
    if (typeof data.cid !== "number" || !Number.isInteger(data.cid) || data.cid <= 0) return null
    if (typeof data.sv !== "number" || !Number.isInteger(data.sv)) return null
    if (typeof data.exp !== "number" || data.exp < (options.now ?? Date.now())) return null
    return { cid: data.cid, sv: data.sv, exp: data.exp }
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Magic-link tokens
// ---------------------------------------------------------------------------

/** 32 random bytes, base64url. Only the sha256 of this ever reaches the DB. */
export function generateMagicLinkToken(): string {
  return randomBytes(32).toString("base64url")
}

export function hashMagicLinkToken(token: string): string {
  return createHash("sha256").update(token).digest("hex")
}

/**
 * Constant-time comparison of two sha256 hex digests. Both must be 64 hex
 * characters; anything else is a mismatch (and never throws).
 */
export function safeHashEquals(a: string, b: string): boolean {
  if (!/^[0-9a-f]{64}$/i.test(a) || !/^[0-9a-f]{64}$/i.test(b)) return false
  const bufA = Buffer.from(a, "hex")
  const bufB = Buffer.from(b, "hex")
  if (bufA.length !== bufB.length) return false
  return timingSafeEqual(bufA, bufB)
}

/** sha256 hex of an arbitrary string, used for IP hashes in the view pipeline. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex")
}

/** Cookie options for the contributor session. */
export function contributorCookieOptions(maxAgeSeconds = CONTRIBUTOR_SESSION_TTL_DAYS * 24 * 60 * 60) {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: maxAgeSeconds,
  }
}
