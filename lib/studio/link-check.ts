/**
 * Broken-link checking.
 *
 * A news site's credibility dies with its links, and a link that worked at
 * publish time can rot silently. This is the server half: it decides, from a
 * status code, whether a link is fine, and it does the fetching through
 * lib/net/safe-fetch.ts, so the same guard covers this, the image importer and
 * the submission source fetch. The pure half (finding the links in a document)
 * is lib/studio/link-extract.ts, which the editor can bundle.
 *
 * Safety: a document is contributor-supplied text, so without that guard a link
 * would be a way to make the server probe its own network.
 */

import {
  isBlockedHostname,
  isSafeFetchError,
  safeFetch,
  type DnsResolver,
  type SafeFetchTransport,
} from "@/lib/net/safe-fetch"
import { isCheckable } from "./link-extract"

export { collectExternalLinks, isCheckable } from "./link-extract"
export type { JsonNode, LinkRef } from "./link-extract"

export type LinkResult = {
  href: string
  /** HTTP status, or 0 when the request never produced one. */
  status: number
  ok: boolean
  reason?: string
}

export type LinkCheckDeps = {
  resolver?: DnsResolver
  transport?: SafeFetchTransport
  timeoutMs?: number
}

const MAX_LINKS = 25
const DEFAULT_TIMEOUT_MS = 8000
const USER_AGENT = "OtakuNaijaLinkCheck/1.0 (+https://otakunaija.name.ng)"

/**
 * Private and loopback destinations, refused before any request is made.
 *
 * Kept as a named export because the editor and the tests ask the question, but
 * the ranges themselves live in lib/net/safe-fetch.ts and nowhere else.
 */
export function isPrivateHost(hostname: string): boolean {
  return isBlockedHostname(hostname)
}

/** A refusal, said the way the editor has always said it. */
function reasonFor(error: unknown): string {
  if (!isSafeFetchError(error)) return "The site could not be reached."
  switch (error.code) {
    case "invalid_url":
      return "That is not a valid URL."
    case "unsupported_protocol":
      return "Only http and https links are checked."
    case "private_host":
      return "That link points at a private address."
    case "credentials":
      return "That link is not a public web address."
    case "bad_port":
      return "That link is not on a public web port."
    case "timeout":
      return "The site did not answer in time."
    default:
      return "The site could not be reached."
  }
}

async function request(href: string, method: "HEAD" | "GET", deps: LinkCheckDeps): Promise<LinkResult> {
  try {
    const response = await safeFetch(href, {
      method,
      readBody: false,
      timeoutMs: deps.timeoutMs ?? DEFAULT_TIMEOUT_MS,
      resolver: deps.resolver,
      transport: deps.transport,
      headers: { "user-agent": USER_AGENT },
    })
    return { href, status: response.status, ok: response.status >= 200 && response.status < 400 }
  } catch (error) {
    return { href, status: 0, ok: false, reason: reasonFor(error) }
  }
}

/** `HEAD` first (cheap), `GET` if the server refuses `HEAD`. */
export async function checkOne(href: string, deps: LinkCheckDeps = {}): Promise<LinkResult> {
  const head = await request(href, "HEAD", deps)
  if (head.status === 405 || head.status === 403 || head.status === 501) {
    return request(href, "GET", deps)
  }
  return head
}

/** At most `limit` links, `concurrency` at a time. */
export async function checkLinks(
  hrefs: string[],
  options: LinkCheckDeps & { concurrency?: number; limit?: number } = {},
): Promise<LinkResult[]> {
  const limit = Math.min(options.limit ?? MAX_LINKS, MAX_LINKS)
  const unique = [...new Set(hrefs.filter(isCheckable))].slice(0, limit)
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 5, 8))
  const results: LinkResult[] = []
  let cursor = 0

  async function worker() {
    while (cursor < unique.length) {
      const href = unique[cursor++]
      results.push(await checkOne(href, options))
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker))
  // Keep reading order so a report is stable.
  return unique.map((href) => results.find((result) => result.href === href)!)
}
