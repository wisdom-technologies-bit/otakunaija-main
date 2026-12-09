import { describe, expect, it } from "vitest"
import { fetchSourceText, htmlToText, isFetchableSourceUrl } from "./source-fetch"
import { fakeTransport, publicDns } from "@/tests/helpers/fake-transport"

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
    const { transport, calls } = fakeTransport(() => ({ status: 200, body: "secret" }))
    const result = await fetchSourceText("http://169.254.169.254/latest", { resolver: publicDns, transport })
    expect(result).toEqual({ ok: false, reason: "private_host" })
    expect(calls).toHaveLength(0)
  })

  it("refuses a hostname that resolves to a private address", async () => {
    const { transport, calls } = fakeTransport(() => ({ status: 200, body: "secret" }))
    const resolver = async () => [{ address: "127.0.0.1", family: 4 }]
    const result = await fetchSourceText("https://looks-public.example/a", { resolver, transport })
    expect(result).toEqual({ ok: false, reason: "private_host" })
    expect(calls).toHaveLength(0)
  })

  it("re-checks the host after a redirect", async () => {
    const { transport, calls } = fakeTransport(() => ({
      status: 302,
      headers: { location: "http://127.0.0.1/internal" },
    }))
    const result = await fetchSourceText("https://example.com/a", { resolver: publicDns, transport })
    expect(result).toEqual({ ok: false, reason: "private_host" })
    expect(calls).toHaveLength(1)
  })

  it("reads and reduces a normal page", async () => {
    const { transport } = fakeTransport(() => ({
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
      body: "<p>The studio announced season two.</p>",
    }))
    const result = await fetchSourceText("https://example.com/a", { resolver: publicDns, transport })
    expect(result).toMatchObject({ ok: true, text: "The studio announced season two." })
  })

  it("reports an HTTP error without throwing", async () => {
    const { transport } = fakeTransport(() => ({ status: 404 }))
    expect(await fetchSourceText("https://example.com/a", { resolver: publicDns, transport })).toEqual({
      ok: false,
      reason: "http_error",
    })
  })

  it("refuses a body that is too large", async () => {
    const chunk = new Uint8Array(1024)
    const { transport } = fakeTransport(() => ({
      status: 200,
      headers: { "content-type": "text/html" },
      chunks: Array.from({ length: 300 }, () => chunk),
    }))
    expect(await fetchSourceText("https://example.com/big", { resolver: publicDns, transport })).toEqual({
      ok: false,
      reason: "too_large",
    })
  })

  it("turns a stalled body into a timeout", async () => {
    const { transport } = fakeTransport(() => ({ status: 200, stall: true }))
    expect(
      await fetchSourceText("https://slow.example/a", { resolver: publicDns, transport, timeoutMs: 10 }),
    ).toEqual({ ok: false, reason: "timeout" })
  })
})
