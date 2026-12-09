/**
 * Broken-link checking.
 *
 * A news site's credibility dies with its links, and a link that worked at
 * publish time can rot silently. This module is the pure part: it collects the
 * external links out of a document and decides, from a status code, whether a
 * link is fine. The fetching lives behind an injected `fetch` so the rules can
 * be tested without the network, and the cron route reuses exactly these.
 *
 * Safety: only http(s) is ever fetched, and hosts that resolve to loopback or
 * private ranges are refused before a request is made. A document is
 * contributor-supplied text, so without that guard it would be a way to make
 * the server probe its own network.
 */

export type LinkRef = { href: string; index: number }

export type LinkResult = {
  href: string
  /** HTTP status, or 0 when the request never produced one. */
  status: number
  ok: boolean
  reason?: string
}

export type JsonNode = { type?: string; attrs?: Record<string, unknown>; content?: JsonNode[]; text?: string; marks?: { type?: string; attrs?: Record<string, unknown> }[] }

const MAX_LINKS = 25
const DEFAULT_TIMEOUT_MS = 8000

function isCheckable(href: string): boolean {
  if (!href) return false
  const trimmed = href.trim()
  if (!/^https?:\/\//i.test(trimmed)) return false
  // Our own pages cannot rot in the same way, and checking them would hammer
  // the site from its own cron.
  try {
    const host = new URL(trimmed).hostname.toLowerCase()
    if (host === "otakunaija.name.ng" || host.endsWith(".otakunaija.name.ng")) return false
  } catch {
    return false
  }
  return true
}

/** Private and loopback destinations, refused before any request is made. */
export function isPrivateHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (host === "localhost" || host.endsWith(".localhost") || host === "::1") return true
  if (/^127\./.test(host) || /^10\./.test(host) || /^192\.168\./.test(host)) return true
  if (/^172\.(1[6-9]|2\d|3[01])\./.test(host)) return true
  if (/^169\.254\./.test(host)) return true
  if (host === "0.0.0.0" || host === "::") return true
  return false
}

function walk(node: JsonNode, index: number, out: LinkRef[]): void {
  if (node.type === "text") {
    for (const mark of node.marks ?? []) {
      if (mark.type !== "link") continue
      const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : ""
      if (isCheckable(href)) out.push({ href: href.trim(), index })
    }
  }
  for (const child of node.content ?? []) walk(child, index + 1, out)
}

/** Every distinct external link in the document, in reading order. */
export function collectExternalLinks(doc: JsonNode): LinkRef[] {
  const found: LinkRef[] = []
  walk(doc, 0, found)
  const seen = new Set<string>()
  return found.filter((link) => {
    if (seen.has(link.href)) return false
    seen.add(link.href)
    return true
  })
}

/** `HEAD` first (cheap), `GET` if the server refuses `HEAD`. */
export async function checkOne(
  href: string,
  fetchImpl: typeof fetch = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
): Promise<LinkResult> {
  let url: URL
  try {
    url = new URL(href)
  } catch {
    return { href, status: 0, ok: false, reason: "That is not a valid URL." }
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { href, status: 0, ok: false, reason: "Only http and https links are checked." }
  }
  if (isPrivateHost(url.hostname)) {
    return { href, status: 0, ok: false, reason: "That link points at a private address." }
  }

  const attempt = async (method: "HEAD" | "GET"): Promise<Response> => {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    try {
      return await fetchImpl(url.toString(), {
        method,
        redirect: "follow",
        signal: controller.signal,
        headers: { "user-agent": "OtakuNaijaLinkCheck/1.0 (+https://otakunaija.name.ng)" },
      })
    } finally {
      clearTimeout(timer)
    }
  }

  try {
    let response = await attempt("HEAD")
    if (response.status === 405 || response.status === 403 || response.status === 501) {
      response = await attempt("GET")
    }
    const status = response.status
    return { href, status, ok: status >= 200 && status < 400 }
  } catch (error) {
    const aborted = error instanceof Error && error.name === "AbortError"
    return { href, status: 0, ok: false, reason: aborted ? "The site did not answer in time." : "The site could not be reached." }
  }
}

/** At most `limit` links, `concurrency` at a time. */
export async function checkLinks(
  hrefs: string[],
  options: { fetchImpl?: typeof fetch; timeoutMs?: number; concurrency?: number; limit?: number } = {},
): Promise<LinkResult[]> {
  const limit = Math.min(options.limit ?? MAX_LINKS, MAX_LINKS)
  const unique = [...new Set(hrefs.filter(isCheckable))].slice(0, limit)
  const concurrency = Math.max(1, Math.min(options.concurrency ?? 5, 8))
  const results: LinkResult[] = []
  let cursor = 0

  async function worker() {
    while (cursor < unique.length) {
      const href = unique[cursor++]
      results.push(await checkOne(href, options.fetchImpl ?? fetch, options.timeoutMs ?? DEFAULT_TIMEOUT_MS))
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, unique.length) }, worker))
  // Keep reading order so a report is stable.
  return unique.map((href) => results.find((result) => result.href === href)!)
}
