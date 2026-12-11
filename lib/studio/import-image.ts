/**
 * Importing a picture that already lives somewhere else.
 *
 * A writer pastes an image URL; the studio downloads it server-side and stores
 * it like any other asset, so the article never hotlinks someone else's server
 * (which breaks when they move the file, and leaks the reader's IP to them).
 *
 * The fetch is the dangerous part. It goes through lib/net/safe-fetch.ts, which
 * resolves the host, refuses any private or reserved answer, pins the socket to
 * the checked address and re-checks every redirect hop. This module adds only
 * what is about images: the byte ceiling (8 MB), the accepted content type and
 * a byte sniff, because a URL ending in .png is not a promise.
 */

import { sniffImage } from "@/lib/contributors/images"
import {
  isBlockedHostname,
  isSafeFetchError,
  safeFetch,
  type DnsResolver,
  type SafeFetchTransport,
} from "@/lib/net/safe-fetch"

export const IMPORT_MAX_BYTES = 8 * 1024 * 1024
const MAX_REDIRECTS = 3
const TIMEOUT_MS = 10_000
const USER_AGENT = "OtakuNaija-Studio/1.0 (+https://otakunaija.com)"

export type ImportResult =
  | { ok: true; buffer: Buffer; contentType: string; ext: string }
  | { ok: false; status: number; error: string }

export type ImportDeps = {
  resolver?: DnsResolver
  transport?: SafeFetchTransport
  limit?: number
  /**
   * TEST ONLY, and dead in production: lets the end-to-end test point the
   * importer at a loopback fixture server. See SafeFetchOptions.
   */
  allowPrivateHosts?: boolean
}

/** Hosts that must never be fetched, however the URL is written. */
export function isBlockedHost(hostname: string): boolean {
  return isBlockedHostname(hostname)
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
  if (isBlockedHostname(url.hostname)) return null
  url.hash = ""
  return url
}

function refusal(error: unknown): ImportResult {
  if (!isSafeFetchError(error)) return { ok: false, status: 502, error: "That image could not be fetched." }
  switch (error.code) {
    case "too_large":
      return { ok: false, status: 413, error: "That image is too large to import." }
    case "too_many_redirects":
      return { ok: false, status: 400, error: "That link redirects too many times." }
    case "invalid_url":
    case "unsupported_protocol":
    case "credentials":
    case "bad_port":
    case "private_host":
      return { ok: false, status: 400, error: "That address is not allowed." }
    default:
      return { ok: false, status: 502, error: "That image could not be fetched." }
  }
}

export async function fetchRemoteImage(url: URL, deps: ImportDeps = {}): Promise<ImportResult> {
  const limit = deps.limit ?? IMPORT_MAX_BYTES
  let response: Awaited<ReturnType<typeof safeFetch>>
  try {
    response = await safeFetch(url.toString(), {
      method: "GET",
      maxBytes: limit,
      maxRedirects: MAX_REDIRECTS,
      timeoutMs: TIMEOUT_MS,
      headers: { accept: "image/*", "user-agent": USER_AGENT },
      resolver: deps.resolver,
      transport: deps.transport,
      allowPrivateHosts: deps.allowPrivateHosts,
    })
  } catch (error) {
    return refusal(error)
  }

  if (!response.ok) {
    return { ok: false, status: 502, error: `That link answered ${response.status}.` }
  }

  const sniffed = sniffImage(response.body)
  if (!sniffed) {
    return { ok: false, status: 415, error: "That link is not a JPEG, PNG or WebP image." }
  }
  return { ok: true, buffer: response.body, contentType: sniffed.mime, ext: sniffed.ext }
}
