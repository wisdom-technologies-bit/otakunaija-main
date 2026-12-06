/**
 * Optional Cloudflare Turnstile on the sign-in form.
 *
 * Both keys must be set for it to be enforced:
 *   NEXT_PUBLIC_TURNSTILE_SITE_KEY  (public, rendered into the form)
 *   TURNSTILE_SECRET_KEY            (secret, verified server-side)
 *
 * With either one missing the form still works, protected only by the honeypot
 * and the rate limits. That is the documented behaviour, not a silent fallback.
 */

export function turnstileSiteKey(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = (env.NEXT_PUBLIC_TURNSTILE_SITE_KEY ?? "").trim()
  return value || null
}

export function turnstileEnforced(env: NodeJS.ProcessEnv = process.env): boolean {
  return Boolean(turnstileSiteKey(env) && (env.TURNSTILE_SECRET_KEY ?? "").trim())
}

const VERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify"

export type TurnstileResult = { ok: true; skipped: boolean } | { ok: false; reason: string }

export async function verifyTurnstile(
  token: string | null | undefined,
  ip: string,
  env: NodeJS.ProcessEnv = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<TurnstileResult> {
  if (!turnstileEnforced(env)) return { ok: true, skipped: true }
  if (!token) return { ok: false, reason: "turnstile_missing" }
  try {
    const body = new URLSearchParams({
      secret: (env.TURNSTILE_SECRET_KEY ?? "").trim(),
      response: token,
    })
    if (ip && ip !== "unknown") body.set("remoteip", ip)
    const response = await fetchImpl(VERIFY_URL, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body,
      signal: AbortSignal.timeout(8_000),
    })
    if (!response.ok) return { ok: false, reason: `turnstile_http_${response.status}` }
    const payload = (await response.json().catch(() => null)) as { success?: boolean } | null
    return payload?.success ? { ok: true, skipped: false } : { ok: false, reason: "turnstile_failed" }
  } catch {
    return { ok: false, reason: "turnstile_unreachable" }
  }
}
