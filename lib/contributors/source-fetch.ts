/**
 * Fetching a source page to check whether a submission is mostly a copy of it.
 *
 * The request goes through lib/net/safe-fetch.ts, which does the SSRF work:
 *   - http or https only, ports 80 and 443 only, no credentials in the URL
 *   - the host is resolved with `dns.promises.lookup(host, { all: true })`, and
 *     ANY private or reserved answer refuses the request
 *   - the socket is pinned to the checked address, so a DNS rebind between the
 *     check and the connect cannot move it
 *   - redirects are followed by hand, at most three, and every hop is checked
 *     and resolved again
 *   - 3 second timeout, 200 KB cap, no cookies and no caller headers
 *
 * This module adds the part that is about text: the content-type gate and the
 * reduction of HTML to text before comparison. It is a best-effort signal for
 * an editor, it never affects publishing, and the request is outbound only.
 */

import {
  isSafeFetchError,
  parsePublicUrl,
  safeFetch,
  type DnsResolver,
  type SafeFetchTransport,
} from "@/lib/net/safe-fetch"

export type SourceFetchResult =
  | { ok: true; text: string; finalUrl: string }
  | { ok: false; reason: "invalid_url" | "private_host" | "timeout" | "too_large" | "http_error" | "unsupported" }

export type SourceFetchDeps = {
  resolver?: DnsResolver
  transport?: SafeFetchTransport
  timeoutMs?: number
}

const MAX_BYTES = 200 * 1024
const TIMEOUT_MS = 3_000
const USER_AGENT = "OtakuNaijaContributorReview/1.0 (+https://otakunaija.name.ng/contributors)"

export function isFetchableSourceUrl(rawUrl: string): boolean {
  return parsePublicUrl(rawUrl) !== null
}

export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\s+/g, " ")
    .trim()
}

function reasonFor(error: unknown): SourceFetchResult {
  if (!isSafeFetchError(error)) return { ok: false, reason: "http_error" }
  switch (error.code) {
    case "too_large":
      return { ok: false, reason: "too_large" }
    case "timeout":
      return { ok: false, reason: "timeout" }
    case "invalid_url":
    case "unsupported_protocol":
    case "credentials":
    case "bad_port":
    case "private_host":
      return { ok: false, reason: "private_host" }
    default:
      return { ok: false, reason: "http_error" }
  }
}

export async function fetchSourceText(rawUrl: string, deps: SourceFetchDeps = {}): Promise<SourceFetchResult> {
  const url = parsePublicUrl(rawUrl)
  if (!url) return { ok: false, reason: "private_host" }

  let response: Awaited<ReturnType<typeof safeFetch>>
  try {
    response = await safeFetch(url.toString(), {
      method: "GET",
      maxBytes: MAX_BYTES,
      maxRedirects: 3,
      timeoutMs: deps.timeoutMs ?? TIMEOUT_MS,
      headers: { "user-agent": USER_AGENT, accept: "text/html,text/plain;q=0.9" },
      resolver: deps.resolver,
      transport: deps.transport,
    })
  } catch (error) {
    return reasonFor(error)
  }

  if (!response.ok) return { ok: false, reason: "http_error" }

  const contentType = response.headers.get("content-type") ?? ""
  if (contentType && !/text\/html|text\/plain|application\/xhtml/i.test(contentType)) {
    return { ok: false, reason: "unsupported" }
  }

  return { ok: true, text: htmlToText(response.body.toString("utf8")), finalUrl: response.url }
}
