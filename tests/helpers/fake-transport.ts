import type { DnsResolver, SafeFetchTransport, TransportResponse } from "@/lib/net/safe-fetch"

/**
 * A transport stand-in for the safe-fetch tests and for the modules that use
 * it: no sockets, no network, and every call recorded so a test can assert
 * which address the request was pinned to.
 */

export type TransportCall = {
  url: string
  method: string
  address: string
  family: number
  headers: Record<string, string>
}

export type FakeReply = {
  status: number
  headers?: Record<string, string>
  body?: Uint8Array | string | null
  /** Several chunks, to exercise the byte cap mid-stream. */
  chunks?: Uint8Array[]
  /** Never yields: for the timeout test. */
  stall?: boolean
}

export type FakeTransport = {
  transport: SafeFetchTransport
  calls: TransportCall[]
  closed: () => number
}

export function fakeTransport(reply: (call: TransportCall) => FakeReply): FakeTransport {
  const calls: TransportCall[] = []
  let closes = 0

  const transport: SafeFetchTransport = async (request) => {
    const call: TransportCall = {
      url: request.url.toString(),
      method: request.method,
      address: request.address,
      family: request.family,
      headers: request.headers,
    }
    calls.push(call)
    const spec = reply(call)
    const headers = new Headers(spec.headers ?? {})

    let body: AsyncIterable<Uint8Array> | null = null
    if (spec.stall) {
      body = (async function* never() {
        await new Promise<void>(() => {})
      })()
    } else if (spec.chunks) {
      const chunks = spec.chunks
      body = (async function* once() {
        for (const chunk of chunks) yield chunk
      })()
    } else if (spec.body !== undefined && spec.body !== null) {
      const bytes = typeof spec.body === "string" ? new TextEncoder().encode(spec.body) : spec.body
      body = (async function* once() {
        yield bytes
      })()
    }

    const response: TransportResponse = {
      status: spec.status,
      headers,
      body,
      close: async () => {
        closes += 1
      },
    }
    return response
  }

  return { transport, calls, closed: () => closes }
}

/** A resolver that answers one public address, for tests that only care about status. */
export const publicDns: DnsResolver = async () => [{ address: "93.184.216.34", family: 4 }]

/** A resolver that answers whatever the test says, and records the hostnames. */
export function fakeDns(answers: (hostname: string) => { address: string; family?: number }[]): {
  resolver: DnsResolver
  hosts: string[]
} {
  const hosts: string[] = []
  const resolver: DnsResolver = async (hostname) => {
    hosts.push(hostname)
    return answers(hostname).map((answer) => ({ address: answer.address, family: answer.family ?? (answer.address.includes(":") ? 6 : 4) }))
  }
  return { resolver, hosts }
}
