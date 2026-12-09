import { describe, expect, it } from "vitest"
import { checkLinks, checkOne, collectExternalLinks, isPrivateHost } from "@/lib/studio/link-check"
import { fakeTransport, publicDns } from "@/tests/helpers/fake-transport"

/**
 * The link checker's rules, with the resolver and transport injected: no DNS
 * and no network in the suite. The SSRF ranges themselves are tested in
 * lib/net/safe-fetch.test.ts, where they now live.
 */
function doc(...hrefs: (string | null)[]) {
  return {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: hrefs.map((href) =>
          href === null
            ? { type: "text", text: "plain" }
            : { type: "text", text: "a link", marks: [{ type: "link", attrs: { href } }] },
        ),
      },
    ],
  }
}

describe("collectExternalLinks", () => {
  it("keeps external links and drops everything else", () => {
    const links = collectExternalLinks(doc("https://example.com/a", "/local", "#top", "mailto:a@b.c", "https://example.com/b"))
    expect(links.map((link) => link.href)).toEqual(["https://example.com/a", "https://example.com/b"])
  })

  it("deduplicates the same URL used twice", () => {
    expect(collectExternalLinks(doc("https://example.com/a", "https://example.com/a"))).toHaveLength(1)
  })

  it("skips our own pages, which cannot rot and should not be hammered by our cron", () => {
    expect(collectExternalLinks(doc("https://otakunaija.name.ng/blog/x", "https://cdn.otakunaija.name.ng/a"))).toHaveLength(0)
  })
})

describe("isPrivateHost", () => {
  it("refuses loopback and private ranges", () => {
    for (const host of ["localhost", "127.0.0.1", "10.1.2.3", "192.168.0.5", "172.16.4.4", "169.254.1.1", "::1"]) {
      expect(isPrivateHost(host)).toBe(true)
    }
  })

  it("allows public hosts", () => {
    for (const host of ["example.com", "8.8.8.8", "172.32.0.1"]) expect(isPrivateHost(host)).toBe(false)
  })
})

describe("checkOne", () => {
  it("treats 2xx and 3xx as fine", async () => {
    const { transport } = fakeTransport((call) =>
      call.url === "https://example.com/a"
        ? { status: 301, headers: { location: "https://example.com/b" } }
        : { status: 200 },
    )
    expect((await checkOne("https://example.com/a", { resolver: publicDns, transport })).ok).toBe(true)
  })

  it("reports a 404 as broken", async () => {
    const { transport } = fakeTransport(() => ({ status: 404 }))
    const result = await checkOne("https://example.com/gone", { resolver: publicDns, transport })
    expect(result).toMatchObject({ ok: false, status: 404 })
  })

  it("retries with GET when HEAD is refused", async () => {
    const { transport, calls } = fakeTransport((call) => ({
      status: call.method === "HEAD" ? 405 : 200,
    }))
    const result = await checkOne("https://example.com/head-shy", { resolver: publicDns, transport })
    expect(calls.map((call) => call.method)).toEqual(["HEAD", "GET"])
    expect(result.ok).toBe(true)
  })

  it("never requests a private address", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200 }))
    const result = await checkOne("http://127.0.0.1:5432/", { resolver: publicDns, transport })
    expect(calls).toHaveLength(0)
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/private/)
  })

  it("refuses a hostname that resolves to a private address", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200 }))
    const resolver = async () => [{ address: "10.0.0.5", family: 4 }]
    const result = await checkOne("https://internal.example/a", { resolver, transport })
    expect(calls).toHaveLength(0)
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/private/)
  })

  it("turns a timeout into a reason, not a throw", async () => {
    const transport = async () => {
      await new Promise<never>(() => {})
      throw new Error("unreachable")
    }
    const result = await checkOne("https://slow.example.com", { resolver: publicDns, transport, timeoutMs: 10 })
    expect(result).toMatchObject({ ok: false, status: 0 })
    expect(result.reason).toMatch(/in time/)
  })
})

describe("checkLinks", () => {
  it("keeps reading order and caps the number of links", async () => {
    const { transport } = fakeTransport((call) => ({ status: call.url.endsWith("/bad") ? 500 : 200 }))
    const results = await checkLinks(["https://a.example/1", "https://a.example/bad", "https://a.example/3"], {
      resolver: publicDns,
      transport,
      limit: 2,
    })
    expect(results.map((result) => result.href)).toEqual(["https://a.example/1", "https://a.example/bad"])
    expect(results.map((result) => result.ok)).toEqual([true, false])
  })
})
