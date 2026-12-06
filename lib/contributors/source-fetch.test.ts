import { describe, expect, it, vi } from "vitest"
import { fetchSourceText, htmlToText, isFetchableSourceUrl } from "./source-fetch"

describe("isFetchableSourceUrl", () => {
  it("accepts a normal public https URL", () => {
    expect(isFetchableSourceUrl("https://www.animenewsnetwork.com/news/1")).toBe(true)
    expect(isFetchableSourceUrl("http://example.com/a")).toBe(true)
  })

  it("rejects loopback, private ranges, single-label hosts and credentials", () => {
    const blocked = [
      "http://localhost:3000/admin",
      "http://127.0.0.1/",
      "http://10.0.0.5/",
      "http://172.16.4.4/",
      "http://192.168.1.1/",
      "http://169.254.169.254/latest/meta-data/",
      "http://[::1]/",
      "http://metadata.google.internal/",
      "http://intranet/",
      "https://user:pass@example.com/",
      "file:///etc/passwd",
      "gopher://example.com/",
    ]
    for (const url of blocked) expect(isFetchableSourceUrl(url), url).toBe(false)
  })

  it("rejects garbage", () => {
    expect(isFetchableSourceUrl("not a url")).toBe(false)
    expect(isFetchableSourceUrl("")).toBe(false)
  })
})

describe("htmlToText", () => {
  it("drops scripts, styles and tags", () => {
    const html = `<html><head><style>body{color:red}</style></head><body><script>alert(1)</script><p>Hello&nbsp;<b>world</b></p></body></html>`
    expect(htmlToText(html)).toBe("Hello world")
  })
})

describe("fetchSourceText", () => {
  it("never fetches a private host", async () => {
    const fetchImpl = vi.fn()
    const result = await fetchSourceText("http://169.254.169.254/latest", { fetchImpl })
    expect(result).toEqual({ ok: false, reason: "private_host" })
    expect(fetchImpl).not.toHaveBeenCalled()
  })

  it("re-checks the host after a redirect", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      url: "http://127.0.0.1/internal",
      headers: new Headers({ "content-type": "text/html" }),
      body: null,
      text: async () => "<p>secret</p>",
    })) as unknown as typeof fetch
    const result = await fetchSourceText("https://example.com/a", { fetchImpl })
    expect(result).toEqual({ ok: false, reason: "private_host" })
  })

  it("reads and reduces a normal page", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: true,
      url: "https://example.com/a",
      headers: new Headers({ "content-type": "text/html; charset=utf-8" }),
      body: null,
      text: async () => "<p>The studio announced season two.</p>",
    })) as unknown as typeof fetch
    const result = await fetchSourceText("https://example.com/a", { fetchImpl })
    expect(result).toMatchObject({ ok: true, text: "The studio announced season two." })
  })

  it("reports an HTTP error without throwing", async () => {
    const fetchImpl = vi.fn(async () => ({
      ok: false,
      status: 404,
      url: "https://example.com/a",
      headers: new Headers(),
      body: null,
      text: async () => "",
    })) as unknown as typeof fetch
    expect(await fetchSourceText("https://example.com/a", { fetchImpl })).toEqual({ ok: false, reason: "http_error" })
  })
})
