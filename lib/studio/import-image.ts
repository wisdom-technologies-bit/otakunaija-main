/**
 * Importing a picture that already lives somewhere else.
 *
 * A writer pastes an image URL; the studio downloads it server-side and stores
 * it like any other asset, so the article never hotlinks someone else's server
 * (which breaks when they move the file, and leaks the reader's IP to them).
 *
 * The fetch is the dangerous part, so the rules are explicit and testable:
 *   - only http(s)
 *   - no loopback, private, link-local or metadata addresses (SSRF)
 *   - a redirect chain is followed by hand, and every hop is checked again
 *   - a byte ceiling while streaming, so a huge file cannot exhaust memory
 *   - the bytes are sniffed; a page that is not an image is refused
 */

import { sniffImage } from "@/lib/contributors/images"

export const IMPORT_MAX_BYTES = 8 * 1024 * 1024
const MAX_REDIRECTS = 3
const TIMEOUT_MS = 10_000

export type ImportResult =
  | { ok: true; buffer: Buffer; contentType: string; ext: string }
  | { ok: false; status: number; error: string }

/** Hosts that must never be fetched, however the URL is written. */
export function isBlockedHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (!host) return true
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".internal")) return true
  if (host === "metadata.google.internal" || host === "169.254.169.254") return true

  const v4 = host.match(/^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (a === 10 || a === 127 || a === 0) return true
    if (a === 192 && b === 168) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 169 && b === 254) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    return false
  }

  // IPv6 loopback, unique-local and link-local.
  if (host === "::1" || host === "::") return true
  if (/^f[cd][0-9a-f]{2}:/i.test(host)) return true
  if (/^fe[89ab][0-9a-f]:/i.test(host)) return true
  return false
}

export function parseImportUrl(raw: unknown): URL | null {
  if (typeof raw !== "string") return null
  const trimmed = raw.trim()
  if (trimmed.length === 0 || trimmed.length > 2048) return null
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return null
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return null
  if (isBlockedHost(url.hostname)) return null
  return url
}

/** Reads a response body with a hard ceiling, so a big file stops early. */
async function readCapped(response: Response, limit: number): Promise<Buffer | null> {
  const declared = Number(response.headers.get("content-length") ?? "0")
  if (Number.isFinite(declared) && declared > limit) return null
  if (!response.body) return null

  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > limit) {
      await reader.cancel().catch(() => {})
      return null
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
}

export async function fetchRemoteImage(
  url: URL,
  fetchImpl: typeof fetch = fetch,
  limit = IMPORT_MAX_BYTES,
): Promise<ImportResult> {
  let current = url
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: Response
    try {
      response = await fetchImpl(current, {
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
        headers: { accept: "image/*", "user-agent": "OtakuNaija-Studio/1.0 (+https://otakunaija.com)" },
      })
    } catch {
      return { ok: false, status: 502, error: "That image could not be fetched." }
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get("location")
      if (!location) return { ok: false, status: 502, error: "That link redirects nowhere." }
      let next: URL
      try {
        next = new URL(location, current)
      } catch {
        return { ok: false, status: 400, error: "That link redirects somewhere invalid." }
      }
      if (next.protocol !== "http:" && next.protocol !== "https:") {
        return { ok: false, status: 400, error: "That link redirects somewhere invalid." }
      }
      if (isBlockedHost(next.hostname)) {
        return { ok: false, status: 400, error: "That address is not allowed." }
      }
      current = next
      continue
    }

    if (!response.ok) {
      return { ok: false, status: 502, error: `That link answered ${response.status}.` }
    }

    const buffer = await readCapped(response, limit)
    if (!buffer) {
      return { ok: false, status: 413, error: "That image is too large to import." }
    }
    const sniffed = sniffImage(buffer)
    if (!sniffed) {
      return { ok: false, status: 415, error: "That link is not a JPEG, PNG or WebP image." }
    }
    return { ok: true, buffer, contentType: sniffed.mime, ext: sniffed.ext }
  }

  return { ok: false, status: 400, error: "That link redirects too many times." }
}
