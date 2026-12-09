import { describe, expect, it } from "vitest"
import {
  checkFetchUrl,
  isBlockedHostname,
  isPrivateAddress,
  isSafeFetchError,
  parsePublicUrl,
  safeFetch,
  type SafeFetchCode,
} from "./safe-fetch"
import { fakeDns, fakeTransport, publicDns } from "@/tests/helpers/fake-transport"

/**
 * The SSRF rules, with the resolver and the transport injected: no DNS and no
 * socket in this file. The tests name the exact attacks the review found.
 */

async function refusal(work: Promise<unknown>): Promise<SafeFetchCode> {
  try {
    await work
  } catch (error) {
    if (isSafeFetchError(error)) return error.code
    throw error
  }
  throw new Error("expected the fetch to be refused")
}

function okTransport(body = "hello") {
  return fakeTransport(() => ({ status: 200, headers: { "content-type": "text/plain" }, body }))
}

describe("isPrivateAddress", () => {
  it("refuses the private and reserved IPv4 ranges", () => {
    for (const address of [
      "0.0.0.0",
      "0.1.2.3",
      "10.0.0.1",
      "10.255.255.254",
      "100.64.0.1",
      "100.127.255.255",
      "127.0.0.1",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.0.0.1",
      "192.0.2.10",
      "192.168.1.1",
      "198.18.0.1",
      "198.19.255.255",
      "224.0.0.1",
      "240.0.0.1",
      "255.255.255.255",
    ]) {
      expect(isPrivateAddress(address), address).toBe(true)
    }
  })

  it("allows public IPv4 addresses", () => {
    for (const address of ["8.8.8.8", "1.1.1.1", "93.184.216.34", "172.32.0.1"]) {
      expect(isPrivateAddress(address), address).toBe(false)
    }
  })

  it("refuses loopback, unspecified, mapped, NAT64 and local IPv6", () => {
    for (const address of [
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:10.0.0.1",
      "64:ff9b::7f00:1",
      "64:ff9b::a00:1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "100::1",
      "2001:db8::1",
      "2002:7f00:1::1",
    ]) {
      expect(isPrivateAddress(address), address).toBe(true)
    }
  })

  it("allows public IPv6 addresses", () => {
    for (const address of ["2606:4700:4700::1111", "2a00:1450:4001:81b::200e"]) {
      expect(isPrivateAddress(address), address).toBe(false)
    }
  })
})

describe("isBlockedHostname", () => {
  it("refuses localhost, single labels and local names", () => {
    for (const host of ["localhost", "api.localhost", "intranet", "printer.local", "db.internal", "x.home.arpa"]) {
      expect(isBlockedHostname(host), host).toBe(true)
    }
  })

  it("refuses private addresses written in any form", () => {
    for (const host of ["127.0.0.1", "2130706433", "0x7f.1", "017700000001", "10.0.0.5", "::1", "[::1]"]) {
      expect(isBlockedHostname(host), host).toBe(true)
    }
  })

  it("allows a public name or a public literal", () => {
    for (const host of ["example.com", "images.example.com", "8.8.8.8", "2606:4700:4700::1111"]) {
      expect(isBlockedHostname(host), host).toBe(false)
    }
  })
})

describe("checkFetchUrl", () => {
  it("accepts http and https on the two public ports", () => {
    expect(parsePublicUrl("https://example.com/a")?.toString()).toBe("https://example.com/a")
    expect(parsePublicUrl("http://example.com:80/a")?.toString()).toBe("http://example.com/a")
    expect(parsePublicUrl("https://example.com:443/a")?.toString()).toBe("https://example.com/a")
  })

  it("drops the fragment", () => {
    expect(parsePublicUrl("https://example.com/a#section")?.toString()).toBe("https://example.com/a")
  })

  it("refuses any other port", () => {
    for (const url of ["http://example.com:22/", "https://example.com:8080/", "http://example.com:3000/"]) {
      const checked = checkFetchUrl(url)
      expect("error" in checked && checked.error, url).toBe("bad_port")
    }
  })

  it("refuses credentials in the URL", () => {
    const checked = checkFetchUrl("http://user:pass@example.com/")
    expect("error" in checked && checked.error).toBe("credentials")
  })

  it("refuses anything that is not http(s)", () => {
    for (const url of ["file:///etc/passwd", "ftp://example.com/a", "gopher://example.com/"]) {
      const checked = checkFetchUrl(url)
      expect("error" in checked && checked.error, url).toBe("unsupported_protocol")
    }
  })

  it("refuses obfuscated loopback literals after normalising them", () => {
    for (const url of ["http://2130706433/", "http://0x7f.1/", "http://017700000001/", "http://[::1]/"]) {
      const checked = checkFetchUrl(url)
      expect("error" in checked && checked.error, url).toBe("private_host")
    }
  })
})

describe("safeFetch", () => {
  it("fetches a public host, pinned to the resolved address", async () => {
    const { transport, calls } = okTransport()
    const response = await safeFetch("https://example.com/a", { resolver: publicDns, transport })
    expect(response.status).toBe(200)
    expect(response.ok).toBe(true)
    expect(response.body.toString("utf8")).toBe("hello")
    expect(calls).toHaveLength(1)
    expect(calls[0].address).toBe("93.184.216.34")
    expect(calls[0].url).toBe("https://example.com/a")
  })

  it("refuses a host that resolves to a private address, before any request", async () => {
    for (const address of ["10.1.2.3", "127.0.0.1", "169.254.169.254", "::1", "::ffff:127.0.0.1"]) {
      const { resolver } = fakeDns(() => [{ address }])
      const { transport, calls } = okTransport()
      expect(await refusal(safeFetch("https://looks-public.example/a", { resolver, transport })), address).toBe("private_host")
      expect(calls).toHaveLength(0)
    }
  })

  it("refuses a mixed answer with one private address", async () => {
    const { resolver } = fakeDns(() => [
      { address: "93.184.216.34" },
      { address: "10.0.0.5" },
    ])
    const { transport, calls } = okTransport()
    expect(await refusal(safeFetch("https://mixed.example/a", { resolver, transport }))).toBe("private_host")
    expect(calls).toHaveLength(0)
  })

  it("refuses a redirect to a private host, and never connects to it", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 302,
      headers: { location: "http://10.0.0.5/latest/meta-data" },
    }))
    expect(await refusal(safeFetch("https://example.com/a", { resolver: publicDns, transport }))).toBe("private_host")
    expect(calls).toHaveLength(1)
    expect(calls[0].address).toBe("93.184.216.34")
  })

  it("cannot be moved by a resolver that answers differently on the next call", async () => {
    // The classic rebinding shape: public on the check, private a moment later.
    let call = 0
    const { resolver, hosts } = fakeDns(() => {
      call += 1
      return call === 1 ? [{ address: "93.184.216.34" }] : [{ address: "10.0.0.5" }]
    })
    const { transport, calls } = okTransport()
    const response = await safeFetch("https://rebind.example/a", { resolver, transport })
    expect(response.ok).toBe(true)
    expect(hosts).toHaveLength(1)
    expect(calls).toHaveLength(1)
    expect(calls[0].address).toBe("93.184.216.34")
  })

  it("refuses when the first answer is the private one, even if a later answer is public", async () => {
    let call = 0
    const { resolver } = fakeDns(() => {
      call += 1
      return call === 1 ? [{ address: "10.0.0.5" }] : [{ address: "93.184.216.34" }]
    })
    const { transport, calls } = okTransport()
    expect(await refusal(safeFetch("https://rebind.example/a", { resolver, transport }))).toBe("private_host")
    expect(calls).toHaveLength(0)
  })

  it("follows at most three redirects, re-checking each hop", async () => {
    let hop = 0
    const { transport, calls } = fakeTransport(() => {
      hop += 1
      return { status: 302, headers: { location: `https://example.com/${hop}` } }
    })
    expect(await refusal(safeFetch("https://example.com/0", { resolver: publicDns, transport }))).toBe(
      "too_many_redirects",
    )
    expect(calls).toHaveLength(4)
    for (const call of calls) expect(call.address).toBe("93.184.216.34")
  })

  it("resolves each redirect host again", async () => {
    const { resolver, hosts } = fakeDns((hostname) =>
      hostname === "cdn.example" ? [{ address: "1.1.1.1" }] : [{ address: "93.184.216.34" }],
    )
    const { transport, calls } = fakeTransport((call) =>
      call.url === "https://example.com/a"
        ? { status: 301, headers: { location: "https://cdn.example/b" } }
        : { status: 200, body: "moved" },
    )
    const response = await safeFetch("https://example.com/a", { resolver, transport })
    expect(response.url).toBe("https://cdn.example/b")
    expect(hosts).toEqual(["example.com", "cdn.example"])
    expect(calls.map((call) => call.address)).toEqual(["93.184.216.34", "1.1.1.1"])
  })

  it("sends only the headers it was given, with no cookies or credentials", async () => {
    const { transport, calls } = okTransport()
    await safeFetch("https://example.com/a", {
      resolver: publicDns,
      transport,
      headers: { accept: "text/plain" },
    })
    expect(calls[0].headers).toEqual({ accept: "text/plain" })
  })

  it("aborts an oversized body mid-stream", async () => {
    const chunk = new Uint8Array(1024)
    const { transport, closed } = fakeTransport(() => ({ status: 200, chunks: [chunk, chunk, chunk, chunk] }))
    expect(await refusal(safeFetch("https://example.com/big", { resolver: publicDns, transport, maxBytes: 2048 }))).toBe(
      "too_large",
    )
    expect(closed()).toBe(1)
  })

  it("refuses an oversized declared length without reading it", async () => {
    const { transport } = fakeTransport(() => ({
      status: 200,
      headers: { "content-length": "999999" },
      body: "small",
    }))
    expect(await refusal(safeFetch("https://example.com/big", { resolver: publicDns, transport, maxBytes: 2048 }))).toBe(
      "too_large",
    )
  })

  it("times out a body that never finishes", async () => {
    const { transport } = fakeTransport(() => ({ status: 200, stall: true }))
    expect(await refusal(safeFetch("https://slow.example/a", { resolver: publicDns, transport, timeoutMs: 20 }))).toBe(
      "timeout",
    )
  })

  it("reports a DNS failure as such", async () => {
    const resolver = async () => {
      throw new Error("ENOTFOUND")
    }
    const { transport } = okTransport()
    expect(await refusal(safeFetch("https://nope.example/a", { resolver, transport }))).toBe("dns_failure")
  })

  it("refuses a bad URL before resolving anything", async () => {
    const { resolver, hosts } = fakeDns(() => [{ address: "93.184.216.34" }])
    const { transport } = okTransport()
    expect(await refusal(safeFetch("http://example.com:22/", { resolver, transport }))).toBe("bad_port")
    expect(await refusal(safeFetch("http://user:pass@example.com/", { resolver, transport }))).toBe("credentials")
    expect(await refusal(safeFetch("http://2130706433/", { resolver, transport }))).toBe("private_host")
    expect(hosts).toHaveLength(0)
  })
})
