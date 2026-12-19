/**
 * The one place this server fetches a URL it did not choose.
 *
 * Three features take a URL from a contributor and make the server request it:
 * the link checker, the image importer and the submission source fetch. Sign-up
 * is open, so all three are reachable by any registered user. A string check on
 * the hostname is not enough: `10.0.0.5.nip.io` and `localtest.me` are ordinary
 * names that resolve to private addresses, and `redirect: "follow"` lets a
 * public URL bounce the request somewhere private after the check has passed.
 *
 * The rules here, in order, for the URL and again for every redirect hop:
 *
 *   1. http or https only, ports 80 and 443 only, no credentials in the URL.
 *      The fragment is dropped. An IP literal is normalised first (decimal,
 *      octal, hex and short forms all mean the same address) and then checked.
 *   2. The host is resolved with `dns.promises.lookup(host, { all: true })`.
 *      If ANY answer is private or reserved the request is refused, so a mixed
 *      answer cannot smuggle a private address past the check.
 *   3. The socket is pinned to the address that was checked, through an undici
 *      `Agent` whose `lookup` returns that address. DNS cannot change between
 *      the check and the connect, so rebinding has nothing to rebind. The Host
 *      header and the TLS servername stay the original hostname.
 *   4. Redirects are manual: at most three hops, each re-entering steps 1 and 2.
 *   5. The response body is streamed with a hard byte cap and one total
 *      timeout. No cookies, no credentials, and no caller headers are
 *      forwarded: the only headers on the wire are the ones passed in
 *      `headers`. A REQUEST body (POST/PUT/PATCH only) is dropped on a
 *      redirect and never replayed to a host the caller did not name.
 *
 * Nothing here knows what the body means. Callers decide that.
 */

import { lookup as dnsLookup } from "node:dns/promises"
import { Agent, request as undiciRequest } from "undici"

export type SafeFetchCode =
  | "invalid_url"
  | "unsupported_protocol"
  | "credentials"
  | "bad_port"
  | "private_host"
  | "dns_failure"
  | "timeout"
  | "too_large"
  | "too_many_redirects"
  | "network"

export class SafeFetchError extends Error {
  readonly code: SafeFetchCode

  constructor(code: SafeFetchCode, message?: string) {
    super(message ?? code)
    this.name = "SafeFetchError"
    this.code = code
  }
}

/**
 * Whether the test-only loopback escape hatch is live. False in production,
 * always. Exported so a test can assert it, and so the importer can log when a
 * test run used it.
 */
export function privateFetchAllowed(): boolean {
  return process.env.NODE_ENV !== "production"
}

export function isSafeFetchError(error: unknown): error is SafeFetchError {
  return error instanceof SafeFetchError
}

export type ResolvedAddress = { address: string; family: number }

/** Resolves a hostname. Injected in tests; the default is `dns.promises.lookup`. */
export type DnsResolver = (hostname: string) => Promise<ResolvedAddress[]>

/** One request, already validated, resolved and pinned. */
export type PinnedRequest = {
  url: URL
  method: string
  headers: Record<string, string>
  /**
   * The request body, when the method carries one. Only ever a body the CALLER
   * built (a GraphQL query, a form); this module never derives it from the URL.
   */
  body?: string | Uint8Array
  /** The checked address the socket must connect to. */
  address: string
  family: number
  signal: AbortSignal
}

export type TransportResponse = {
  status: number
  headers: Headers
  body: AsyncIterable<Uint8Array> | null
  /** Releases the socket. Called once the body has been read or discarded. */
  close?: () => Promise<void>
}

/** The wire. Injected in tests; the default is undici with a pinned lookup. */
export type SafeFetchTransport = (request: PinnedRequest) => Promise<TransportResponse>

export type SafeFetchOptions = {
  method?: string
  headers?: Record<string, string>
  maxBytes?: number
  timeoutMs?: number
  maxRedirects?: number
  /** false for a status-only request: the body is discarded, never buffered. */
  readBody?: boolean
  /**
   * A request body for POST, PUT or PATCH. Ignored for GET and HEAD, and
   * dropped on a redirect: a body is never replayed to a host the caller did
   * not name, because that is how a POST becomes a request forgery.
   */
  body?: string | Uint8Array
  resolver?: DnsResolver
  transport?: SafeFetchTransport
  signal?: AbortSignal
  /**
   * TEST ONLY. Allows a request to a loopback address so the image importer can
   * be driven end to end against a local fixture server.
   *
   * It is dead in production: `privateFetchAllowed()` returns false whenever
   * NODE_ENV is "production", so a production build ignores this flag entirely
   * and a test asserts that. There is no environment variable that can turn it
   * on, because an environment variable is exactly the kind of switch that ends
   * up set in the wrong place.
   */
  allowPrivateHosts?: boolean
}

export type SafeFetchResponse = {
  status: number
  ok: boolean
  /** The URL that produced the status, after redirects. */
  url: string
  headers: Headers
  body: Buffer
}

const DEFAULT_MAX_BYTES = 256 * 1024
const DEFAULT_TIMEOUT_MS = 10_000
const DEFAULT_MAX_REDIRECTS = 3
const REDIRECT_STATUS = new Set([301, 302, 303, 307, 308])

/* ------------------------------------------------------------------ *
 * Address literals
 * ------------------------------------------------------------------ */

/**
 * The bytes of an IPv4 literal, in any form `inet_aton` accepts: decimal,
 * octal (leading zero), hex (`0x`), one to four parts, the last part filling
 * the remaining bytes. Returns null when the string is not an IPv4 literal.
 */
function parseIpv4Literal(host: string): number[] | null {
  if (!host) return null
  const parts = host.split(".")
  if (parts.length === 0 || parts.length > 4) return null
  const numbers: number[] = []
  for (const part of parts) {
    if (!/^(0[xX][0-9a-fA-F]+|[0-9]+)$/.test(part)) return null
    let value: number
    if (/^0[xX]/.test(part)) value = Number.parseInt(part.slice(2), 16)
    else if (part.length > 1 && part.startsWith("0")) value = Number.parseInt(part.slice(1), 8)
    else value = Number.parseInt(part, 10)
    if (!Number.isFinite(value) || value < 0) return null
    numbers.push(value)
  }
  const last = numbers.pop() as number
  for (const number of numbers) if (number > 255) return null
  const remaining = 4 - numbers.length
  if (last >= 256 ** remaining) return null
  const bytes = [...numbers]
  for (let index = remaining - 1; index >= 0; index -= 1) {
    bytes.push(Math.floor(last / 256 ** index) % 256)
  }
  return bytes
}

/** The bytes of an IPv6 literal, with any embedded IPv4 tail understood. */
function parseIpv6Literal(host: string): number[] | null {
  if (!host.includes(":")) return null
  const zone = host.indexOf("%")
  let text = zone === -1 ? host : host.slice(0, zone)

  const lastColon = text.lastIndexOf(":")
  const tail = text.slice(lastColon + 1)
  if (tail.includes(".")) {
    const embedded = parseIpv4Literal(tail)
    if (!embedded) return null
    const high = ((embedded[0] << 8) | embedded[1]).toString(16)
    const low = ((embedded[2] << 8) | embedded[3]).toString(16)
    text = `${text.slice(0, lastColon + 1)}${high}:${low}`
  }

  const halves = text.split("::")
  if (halves.length > 2) return null
  const groupsOf = (value: string) => (value === "" ? [] : value.split(":"))
  let groups: string[]
  if (halves.length === 2) {
    const head = groupsOf(halves[0])
    const rest = groupsOf(halves[1])
    const missing = 8 - head.length - rest.length
    if (missing < 0) return null
    groups = [...head, ...Array.from({ length: missing }, () => "0"), ...rest]
  } else {
    groups = groupsOf(text)
  }
  if (groups.length !== 8) return null

  const bytes: number[] = []
  for (const group of groups) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null
    const value = Number.parseInt(group, 16)
    bytes.push((value >> 8) & 0xff, value & 0xff)
  }
  return bytes
}

function isPrivateIpv4(bytes: number[]): boolean {
  const [a, b, c] = bytes
  if (a === 0) return true // 0.0.0.0/8
  if (a === 10) return true // 10/8
  if (a === 100 && b >= 64 && b <= 127) return true // 100.64/10
  if (a === 127) return true // 127/8
  if (a === 169 && b === 254) return true // 169.254/16
  if (a === 172 && b >= 16 && b <= 31) return true // 172.16/12
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true // 192.0.0/24, 192.0.2/24
  if (a === 192 && b === 88 && c === 99) return true // 192.88.99/24
  if (a === 192 && b === 168) return true // 192.168/16
  if (a === 198 && (b === 18 || b === 19)) return true // 198.18/15
  if (a === 198 && b === 51 && c === 100) return true // 198.51.100/24
  if (a === 203 && b === 0 && c === 113) return true // 203.0.113/24
  if (a >= 224) return true // multicast and reserved, including 255.255.255.255
  return false
}

function isPrivateIpv6(bytes: number[]): boolean {
  if (bytes.every((byte) => byte === 0)) return true // ::
  if (bytes.slice(0, 15).every((byte) => byte === 0) && bytes[15] === 1) return true // ::1

  // ::ffff:0:0/96, an IPv4-mapped address: judge the embedded IPv4.
  if (bytes.slice(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff) {
    return isPrivateIpv4(bytes.slice(12))
  }
  // 64:ff9b::/96, NAT64: judge the embedded IPv4.
  if (
    bytes[0] === 0x00 &&
    bytes[1] === 0x64 &&
    bytes[2] === 0xff &&
    bytes[3] === 0x9b &&
    bytes.slice(4, 12).every((byte) => byte === 0)
  ) {
    return isPrivateIpv4(bytes.slice(12))
  }
  // 2002::/16, 6to4: judge the embedded IPv4.
  if (bytes[0] === 0x20 && bytes[1] === 0x02) return isPrivateIpv4(bytes.slice(2, 6))

  if (bytes[0] === 0x01 && bytes[1] === 0x00 && bytes.slice(2, 8).every((byte) => byte === 0)) return true // 100::/64
  if (bytes[0] === 0x20 && bytes[1] === 0x01 && bytes[2] === 0x0d && bytes[3] === 0xb8) return true // 2001:db8::/32
  if ((bytes[0] & 0xfe) === 0xfc) return true // fc00::/7
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0x80) return true // fe80::/10
  if (bytes[0] === 0xfe && (bytes[1] & 0xc0) === 0xc0) return true // fec0::/10
  if (bytes[0] === 0xff) return true // ff00::/8
  return false
}

/** True when the string is an address in a private, loopback, link-local or reserved range. */
export function isPrivateAddress(address: string): boolean {
  const host = address.trim().replace(/^\[|\]$/g, "")
  const v4 = parseIpv4Literal(host)
  if (v4) return isPrivateIpv4(v4)
  const v6 = parseIpv6Literal(host)
  if (v6) return isPrivateIpv6(v6)
  return false
}

/**
 * True only for 127.0.0.0/8 and ::1. The test-only escape hatch is scoped to
 * loopback so that even in a test run, a redirect to link-local metadata
 * (169.254.169.254) or a private LAN address is still refused.
 */
export function isLoopbackAddress(address: string): boolean {
  const host = address.trim().replace(/^\[|\]$/g, "")
  const v4 = parseIpv4Literal(host)
  if (v4) return v4[0] === 127
  const v6 = parseIpv6Literal(host)
  if (v6) return v6.slice(0, 15).every((byte) => byte === 0) && v6[15] === 1
  return false
}

/**
 * True when a hostname must not be fetched: a private or reserved address in
 * any written form, localhost, a single-label name, or a name reserved for
 * local networks. A public address literal is allowed.
 */
export function isBlockedHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "").replace(/\.$/, "")
  if (!host) return true
  if (host === "localhost" || host.endsWith(".localhost")) return true
  if (host.endsWith(".local") || host.endsWith(".internal") || host.endsWith(".home.arpa")) return true
  if (host === "metadata.google.internal") return true
  if (parseIpv4Literal(host) || parseIpv6Literal(host)) return isPrivateAddress(host)
  if (!host.includes(".")) return true
  return false
}

/* ------------------------------------------------------------------ *
 * URL validation
 * ------------------------------------------------------------------ */

type CheckedUrl = { url: URL } | { error: SafeFetchCode }

/**
 * Step 1 of the rules: the URL itself, before anything is resolved. Returns
 * the URL with its fragment dropped, or the reason it cannot be fetched.
 */
export function checkFetchUrl(raw: string, options: { allowPrivate?: boolean } = {}): CheckedUrl {
  const trimmed = raw.trim()
  if (!trimmed) return { error: "invalid_url" }
  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    return { error: "invalid_url" }
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { error: "unsupported_protocol" }
  if (url.username || url.password) return { error: "credentials" }

  const hostname = url.hostname.replace(/^\[|\]$/g, "")
  if (!hostname) return { error: "invalid_url" }
  // The test hatch only ever opens loopback, never a private or link-local
  // literal: 169.254.169.254 stays refused even in a test run.
  if (isBlockedHostname(hostname) && !(options.allowPrivate && isLoopbackAddress(hostname))) {
    return { error: "private_host" }
  }

  const port = url.port === "" ? (url.protocol === "https:" ? 443 : 80) : Number(url.port)
  // A test fixture runs on an arbitrary port; the escape hatch is loopback-only
  // and dead in production, so the public-port rule still holds everywhere real.
  if (!options.allowPrivate && port !== 80 && port !== 443) return { error: "bad_port" }

  url.hash = ""
  return { url }
}

/** The URL when it may be fetched, otherwise null. */
export function parsePublicUrl(raw: string): URL | null {
  const checked = checkFetchUrl(raw)
  return "url" in checked ? checked.url : null
}

/* ------------------------------------------------------------------ *
 * Resolve and pin
 * ------------------------------------------------------------------ */

const defaultResolver: DnsResolver = async (hostname) => {
  const answers = await dnsLookup(hostname, { all: true })
  return answers.map((answer) => ({ address: answer.address, family: answer.family }))
}

function normaliseHost(hostname: string): string {
  return hostname.replace(/^\[|\]$/g, "").replace(/\.$/, "").toLowerCase()
}

/**
 * Step 2: resolve once, refuse if any answer is private, and return the single
 * address the socket will be pinned to.
 */
async function resolvePinned(
  hostname: string,
  resolver: DnsResolver,
  allowPrivate: boolean,
): Promise<ResolvedAddress> {
  const host = normaliseHost(hostname)
  const literalV4 = parseIpv4Literal(host)
  if (literalV4) {
    const address = literalV4.join(".")
    if (isPrivateAddress(address) && !(allowPrivate && isLoopbackAddress(address))) {
      throw new SafeFetchError("private_host", `${host} is a private address`)
    }
    return { address, family: 4 }
  }
  if (parseIpv6Literal(host)) {
    if (isPrivateAddress(host) && !(allowPrivate && isLoopbackAddress(host))) {
      throw new SafeFetchError("private_host", `${host} is a private address`)
    }
    return { address: host, family: 6 }
  }

  let answers: ResolvedAddress[]
  try {
    answers = await resolver(host)
  } catch {
    throw new SafeFetchError("dns_failure", `${host} did not resolve`)
  }
  if (!answers || answers.length === 0) throw new SafeFetchError("dns_failure", `${host} did not resolve`)
  for (const answer of answers) {
    const refused = isPrivateAddress(answer.address) && !(allowPrivate && isLoopbackAddress(answer.address))
    if (refused) {
      throw new SafeFetchError("private_host", `${host} resolves to a private address`)
    }
  }
  return answers[0]
}

/* ------------------------------------------------------------------ *
 * The wire
 * ------------------------------------------------------------------ */

/**
 * A `lookup` that always answers with the pinned address, whichever way node
 * calls it (net asks with `all: true`, older callers ask for one address).
 */
function pinnedLookup(address: string, family: number) {
  return (
    _hostname: string,
    options: unknown,
    callback: (error: NodeJS.ErrnoException | null, address: unknown, family?: number) => void,
  ): void => {
    if (typeof options === "function") {
      ;(options as (error: null, address: string, family: number) => void)(null, address, family)
      return
    }
    if (options && typeof options === "object" && (options as { all?: boolean }).all) {
      callback(null, [{ address, family }])
      return
    }
    callback(null, address, family)
  }
}

const defaultTransport: SafeFetchTransport = async ({ url, method, headers, body, address, family, signal }) => {
  const host = normaliseHost(url.hostname)
  const connect: Record<string, unknown> = { lookup: pinnedLookup(address, family) }
  // TLS still checks the certificate against the hostname, not the IP.
  if (url.protocol === "https:") connect.servername = host

  const agent = new Agent({ connect: connect as never, connections: 1 })
  try {
    const response = await undiciRequest(url, {
      method,
      headers,
      body,
      dispatcher: agent,
      signal,
    })

    const responseHeaders = new Headers()
    for (const [key, value] of Object.entries(response.headers)) {
      if (value === undefined) continue
      if (Array.isArray(value)) for (const item of value) responseHeaders.append(key, String(item))
      else responseHeaders.set(key, String(value))
    }

    return {
      status: response.statusCode,
      headers: responseHeaders,
      body: response.body as unknown as AsyncIterable<Uint8Array>,
      close: async () => {
        // The body has been read or discarded; drop the socket.
        agent.destroy()
      },
    }
  } catch (error) {
    agent.destroy()
    throw error
  }
}

/* ------------------------------------------------------------------ *
 * Body handling
 * ------------------------------------------------------------------ */

function discardBody(body: AsyncIterable<Uint8Array> | null): void {
  if (!body) return
  // undici's BodyReadable emits an `error` event when destroyed mid-flight
  // (UND_ERR_ABORTED). Without a listener that becomes an unhandled error and
  // takes the process down, which a redirect is enough to trigger.
  const withEvents = body as { on?: (event: string, listener: () => void) => void }
  if (typeof withEvents.on === "function") withEvents.on("error", () => {})
  const destroy = (body as { destroy?: () => void }).destroy
  if (typeof destroy === "function") {
    destroy.call(body)
    return
  }
  const cancel = (body as { cancel?: () => Promise<void> }).cancel
  if (typeof cancel === "function") void cancel.call(body).catch(() => {})
}

async function readCapped(body: AsyncIterable<Uint8Array> | null, maxBytes: number): Promise<Buffer> {
  if (!body) return Buffer.alloc(0)
  const chunks: Buffer[] = []
  let total = 0
  for await (const chunk of body) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
    total += buffer.byteLength
    if (total > maxBytes) {
      discardBody(body)
      throw new SafeFetchError("too_large", `the body exceeded ${maxBytes} bytes`)
    }
    chunks.push(buffer)
  }
  return Buffer.concat(chunks)
}

/** Settles with `work`, or rejects as soon as `signal` aborts. */
function abortable<T>(work: Promise<T>, signal: AbortSignal, failure: () => SafeFetchError): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(failure())
      return
    }
    const onAbort = () => reject(failure())
    signal.addEventListener("abort", onAbort, { once: true })
    work.then(
      (value) => {
        signal.removeEventListener("abort", onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener("abort", onAbort)
        reject(error)
      },
    )
  })
}

function transportFailure(timedOut: boolean): SafeFetchError {
  return new SafeFetchError(timedOut ? "timeout" : "network")
}

function asSafeFetchError(error: unknown, timedOut: boolean): SafeFetchError {
  if (isSafeFetchError(error)) return error
  if (timedOut) return new SafeFetchError("timeout")
  const name = error instanceof Error ? error.name : ""
  if (name === "AbortError" || name === "TimeoutError") return new SafeFetchError("timeout")
  return new SafeFetchError("network")
}

/* ------------------------------------------------------------------ *
 * safeFetch
 * ------------------------------------------------------------------ */

/**
 * Fetches a URL the caller did not author, under all the rules at the top of
 * this file. Throws `SafeFetchError` for every refusal, so callers can map a
 * code to their own message.
 */
export async function safeFetch(rawUrl: string, options: SafeFetchOptions = {}): Promise<SafeFetchResponse> {
  const method = (options.method ?? "GET").toUpperCase()
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS
  const readBody = options.readBody ?? true
  const resolver = options.resolver ?? defaultResolver
  const transport = options.transport ?? defaultTransport
  const headers = options.headers ?? {}
  const allowPrivate = options.allowPrivateHosts === true && privateFetchAllowed()

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const forwardAbort = () => controller.abort()
  if (options.signal) {
    if (options.signal.aborted) controller.abort()
    else options.signal.addEventListener("abort", forwardAbort, { once: true })
  }

  // A body belongs to POST, PUT and PATCH. GET and HEAD carry none, so a body
  // handed to them is ignored rather than smuggled onto the wire.
  let currentMethod = method
  let currentBody = method === "GET" || method === "HEAD" ? undefined : options.body

  try {
    const first = checkFetchUrl(rawUrl, { allowPrivate })
    if ("error" in first) throw new SafeFetchError(first.error)
    let current = first.url

    for (let hop = 0; hop <= maxRedirects; hop += 1) {
      const pinned = await abortable(
        resolvePinned(current.hostname, resolver, allowPrivate),
        controller.signal,
        () => transportFailure(timedOut),
      )

      let response: TransportResponse
      try {
        response = await abortable(
          transport({
            url: current,
            method: currentMethod,
            headers,
            body: currentBody,
            address: pinned.address,
            family: pinned.family,
            signal: controller.signal,
          }),
          controller.signal,
          () => transportFailure(timedOut),
        )
      } catch (error) {
        throw asSafeFetchError(error, timedOut)
      }

      try {
        if (REDIRECT_STATUS.has(response.status)) {
          discardBody(response.body)
          if (hop === maxRedirects) throw new SafeFetchError("too_many_redirects")
          const location = response.headers.get("location")
          if (!location) throw new SafeFetchError("network", "a redirect without a location")
          let next: URL
          try {
            next = new URL(location, current)
          } catch {
            throw new SafeFetchError("invalid_url", "a redirect to an invalid URL")
          }
          const checked = checkFetchUrl(next.toString(), { allowPrivate })
          if ("error" in checked) throw new SafeFetchError(checked.error)
          current = checked.url
          // The body and the method are NOT carried across a redirect: a body
          // replayed to a host the caller never named is a request forgery.
          currentMethod = "GET"
          currentBody = undefined
          continue
        }

        const declared = Number(response.headers.get("content-length") ?? "")
        if (readBody && Number.isFinite(declared) && declared > maxBytes) {
          discardBody(response.body)
          throw new SafeFetchError("too_large", `the body declared ${declared} bytes`)
        }

        let body: Buffer
        if (readBody) {
          body = await abortable(
            readCapped(response.body, maxBytes),
            controller.signal,
            () => transportFailure(timedOut),
          )
        } else {
          discardBody(response.body)
          body = Buffer.alloc(0)
        }

        return {
          status: response.status,
          ok: response.status >= 200 && response.status < 300,
          url: current.toString(),
          headers: response.headers,
          body,
        }
      } finally {
        if (response.close) await response.close().catch(() => {})
      }
    }

    throw new SafeFetchError("too_many_redirects")
  } finally {
    clearTimeout(timer)
    options.signal?.removeEventListener("abort", forwardAbort)
  }
}
