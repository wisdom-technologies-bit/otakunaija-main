import { describe, expect, it } from "vitest"
import { checkLinks, checkOne, collectExternalLinks, isPrivateHost } from "@/lib/studio/link-check"

/**
 * The link checker's rules, with `fetch` injected: no network in the suite.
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
    const fetchImpl = (async () => new Response(null, { status: 301 })) as unknown as typeof fetch
    expect((await checkOne("https://example.com/a", fetchImpl)).ok).toBe(true)
  })

  it("reports a 404 as broken", async () => {
    const fetchImpl = (async () => new Response(null, { status: 404 })) as unknown as typeof fetch
    const result = await checkOne("https://example.com/gone", fetchImpl)
    expect(result).toMatchObject({ ok: false, status: 404 })
  })

  it("retries with GET when HEAD is refused", async () => {
    const methods: string[] = []
    const fetchImpl = (async (_url: string, init?: RequestInit) => {
      methods.push(String(init?.method))
      return new Response(null, { status: init?.method === "HEAD" ? 405 : 200 })
    }) as unknown as typeof fetch
    const result = await checkOne("https://example.com/head-shy", fetchImpl)
    expect(methods).toEqual(["HEAD", "GET"])
    expect(result.ok).toBe(true)
  })

  it("never requests a private address", async () => {
    let called = false
    const fetchImpl = (async () => {
      called = true
      return new Response(null, { status: 200 })
    }) as unknown as typeof fetch
    const result = await checkOne("http://127.0.0.1:5432/", fetchImpl)
    expect(called).toBe(false)
    expect(result.ok).toBe(false)
    expect(result.reason).toMatch(/private/)
  })

  it("turns a timeout into a reason, not a throw", async () => {
    const fetchImpl = (async () => {
      const error = new Error("aborted")
      error.name = "AbortError"
      throw error
    }) as unknown as typeof fetch
    const result = await checkOne("https://slow.example.com", fetchImpl, 10)
    expect(result).toMatchObject({ ok: false, status: 0 })
    expect(result.reason).toMatch(/in time/)
  })
})

describe("checkLinks", () => {
  it("keeps reading order and caps the number of links", async () => {
    const fetchImpl = (async (url: string) =>
      new Response(null, { status: url.endsWith("/bad") ? 500 : 200 })) as unknown as typeof fetch
    const results = await checkLinks(["https://a.example/1", "https://a.example/bad", "https://a.example/3"], {
      fetchImpl,
      limit: 2,
    })
    expect(results.map((result) => result.href)).toEqual(["https://a.example/1", "https://a.example/bad"])
    expect(results.map((result) => result.ok)).toEqual([true, false])
  })
})
