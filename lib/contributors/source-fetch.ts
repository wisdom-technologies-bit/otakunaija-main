/**
 * Fetching a source page to check whether a submission is mostly a copy of it.
 *
 * SSRF protection, in order:
 *   - https or http only, no credentials in the URL
 *   - the host must not be a literal private/loopback/link-local address, and
 *     must not be localhost or a .local/.internal name
 *   - redirects are followed but the FINAL url is checked again
 *   - 3 second timeout, 200 KB cap
 *   - HTML is reduced to text before comparison
 *
 * What this does NOT do: resolve DNS and re-check the resolved address. A
 * hostname that resolves to a private IP (DNS rebinding) would get through. That
 * is documented as a known limitation; the fetch is a best-effort signal for an
 * editor, it never affects publishing, and the request is outbound only.
 */

export type SourceFetchResult =
  | { ok: true; text: string; finalUrl: string }
  | { ok: false; reason: "invalid_url" | "private_host" | "timeout" | "too_large" | "http_error" | "unsupported" }

const MAX_BYTES = 200 * 1024
const TIMEOUT_MS = 3_000

function isPrivateHostname(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "")
  if (!host) return true
  if (host === "localhost" || host.endsWith(".localhost")) return true
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return true

  // IPv4 literal
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host)
  if (v4) {
    const [a, b] = [Number(v4[1]), Number(v4[2])]
    if (a === 0 || a === 10 || a === 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a >= 224) return true
    return false
  }

  // IPv6 literal
  if (host.includes(":")) {
    if (host === "::1" || host === "::") return true
    if (/^f[cd][0-9a-f]{2}:/.test(host)) return true
    if (/^fe[89ab][0-9a-f]:/.test(host)) return true
    if (host.startsWith("::ffff:")) return isPrivateHostname(host.slice(7))
    return false
  }

  // A single-label host (no dot) is not a public site.
  if (!host.includes(".")) return true
  return false
}

export function isFetchableSourceUrl(rawUrl: string): boolean {
  let url: URL
  try {
    url = new URL(rawUrl.trim())
  } catch {
    return false
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return false
  if (url.username || url.password) return false
  if (isPrivateHostname(url.hostname)) return false
  return true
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

export async function fetchSourceText(
  rawUrl: string,
  deps: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<SourceFetchResult> {
  if (!isFetchableSourceUrl(rawUrl)) return { ok: false, reason: "private_host" }

  const fetchImpl = deps.fetchImpl ?? fetch
  const timeoutMs = deps.timeoutMs ?? TIMEOUT_MS

  let response: Response
  try {
    response = await fetchImpl(rawUrl, {
      method: "GET",
      redirect: "follow",
      headers: {
        "user-agent": "OtakuNaijaContributorReview/1.0 (+https://otakunaija.name.ng/contributors)",
        accept: "text/html,text/plain;q=0.9",
      },
      signal: AbortSignal.timeout(timeoutMs),
    })
  } catch (error) {
    const name = error instanceof Error ? error.name : ""
    return { ok: false, reason: name === "TimeoutError" || name === "AbortError" ? "timeout" : "http_error" }
  }

  // Redirects: the final URL must still be a public host.
  if (!isFetchableSourceUrl(response.url || rawUrl)) return { ok: false, reason: "private_host" }

  if (!response.ok) return { ok: false, reason: "http_error" }

  const contentType = response.headers.get("content-type") ?? ""
  if (contentType && !/text\/html|text\/plain|application\/xhtml/i.test(contentType)) {
    return { ok: false, reason: "unsupported" }
  }

  const reader = response.body?.getReader()
  if (!reader) {
    const text = await response.text()
    return text.length > MAX_BYTES
      ? { ok: false, reason: "too_large" }
      : { ok: true, text: htmlToText(text), finalUrl: response.url || rawUrl }
  }

  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (value) {
      total += value.byteLength
      if (total > MAX_BYTES) {
        await reader.cancel().catch(() => {})
        return { ok: false, reason: "too_large" }
      }
      chunks.push(value)
    }
  }

  const html = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8")
  return { ok: true, text: htmlToText(html), finalUrl: response.url || rawUrl }
}
