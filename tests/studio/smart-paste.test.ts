import { describe, expect, it } from "vitest"
import { cleanPastedHtml, planPaste } from "@/lib/studio/smart-paste"
import { fetchRemoteImage, isBlockedHost, parseImportUrl, IMPORT_MAX_BYTES } from "@/lib/studio/import-image"

/**
 * Prompt 52, 2.3: what a paste means, and what the importer will fetch.
 *
 * Both are pure so the decisions can be tested without a clipboard or a network:
 * the browser check (scripts/studio/paste-check.mjs) proves the wiring, these
 * prove the rules.
 */

describe("planPaste", () => {
  it("imports a bare image URL instead of hotlinking it", () => {
    expect(planPaste("https://example.com/hero.jpg", false)).toEqual({
      kind: "import-image",
      url: "https://example.com/hero.jpg",
    })
  })

  it("knows the hosts that serve images without an extension", () => {
    expect(planPaste("https://i.imgur.com/abc123", false).kind).toBe("import-image")
    expect(planPaste("https://res.cloudinary.com/x/image/upload/v1/a", false).kind).toBe("import-image")
  })

  it("turns a bare URL into a link when text is selected", () => {
    expect(planPaste("https://otakunaija.com/review", true)).toEqual({
      kind: "link-selection",
      url: "https://otakunaija.com/review",
    })
  })

  it("leaves a bare URL alone with nothing selected", () => {
    expect(planPaste("https://otakunaija.com/review", false).kind).toBe("text")
  })

  it("leaves ordinary prose alone, even if it contains a link", () => {
    const prose = "Read the review at https://otakunaija.com/review before Friday."
    expect(planPaste(prose, true).kind).toBe("text")
  })

  it("ignores an empty clipboard", () => {
    expect(planPaste("   ", true).kind).toBe("text")
  })

  it("does not treat a non-image URL with an image-ish query as an image", () => {
    expect(planPaste("https://example.com/page?img=hero.jpg", false).kind).toBe("text")
  })
})

describe("cleanPastedHtml", () => {
  it("drops Word's conditional comments and namespace wrappers", () => {
    const word = '<!--[if gte mso 9]><xml><o:OfficeDocumentSettings/></xml><![endif]--><p class=MsoNormal style="margin:0">Hello</p>'
    expect(cleanPastedHtml(word)).toBe("<p>Hello</p>")
  })

  it("keeps structure and drops presentation", () => {
    const docs =
      '<h2 style="color:#111" class="title">Heading</h2><ul style="list-style:disc"><li><span style="font-weight:700">One</span></li></ul>'
    expect(cleanPastedHtml(docs)).toBe("<h2>Heading</h2><ul><li>One</li></ul>")
  })

  it("keeps links and emphasis", () => {
    const html = '<p><a href="https://otakunaija.com" style="color:red"><strong>Read</strong></a></p>'
    expect(cleanPastedHtml(html)).toBe('<p><a href="https://otakunaija.com"><strong>Read</strong></a></p>')
  })

  it("removes the bullet character Word puts before list items", () => {
    expect(cleanPastedHtml("<ul><li>• One</li></ul>")).toBe("<ul><li>One</li></ul>")
  })

  it("returns an empty string for empty input", () => {
    expect(cleanPastedHtml("")).toBe("")
  })
})

describe("parseImportUrl", () => {
  it("accepts a public https image link", () => {
    expect(parseImportUrl("https://images.example.com/a.png")?.hostname).toBe("images.example.com")
  })

  it("refuses anything that is not http(s)", () => {
    expect(parseImportUrl("file:///etc/passwd")).toBeNull()
    expect(parseImportUrl("data:image/png;base64,AAAA")).toBeNull()
    expect(parseImportUrl("javascript:alert(1)")).toBeNull()
  })

  it("refuses private and loopback hosts", () => {
    for (const host of [
      "http://127.0.0.1/a.png",
      "http://localhost/a.png",
      "http://10.0.0.5/a.png",
      "http://192.168.1.2/a.png",
      "http://172.16.4.4/a.png",
      "http://169.254.169.254/latest/meta-data",
      "http://[::1]/a.png",
      "http://metadata.google.internal/x.png",
    ]) {
      expect(parseImportUrl(host), host).toBeNull()
    }
  })

  it("refuses nonsense and empty input", () => {
    expect(parseImportUrl("not a url")).toBeNull()
    expect(parseImportUrl("")).toBeNull()
    expect(parseImportUrl(undefined)).toBeNull()
  })

  it("agrees with isBlockedHost on a public address", () => {
    expect(isBlockedHost("images.example.com")).toBe(false)
    expect(isBlockedHost("100.64.0.1")).toBe(true)
  })
})

/** A fetch stand-in that answers with a fixed status, headers and body. */
function fakeFetch(status: number, body: Uint8Array | null, headers: Record<string, string> = {}): typeof fetch {
  return (async () =>
    new Response(body ? new Blob([body as unknown as BlobPart]) : null, { status, headers })) as unknown as typeof fetch
}

const PNG_BYTES = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
])

describe("fetchRemoteImage", () => {
  it("accepts real PNG bytes", async () => {
    const result = await fetchRemoteImage(new URL("https://images.example.com/a.png"), fakeFetch(200, PNG_BYTES))
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.ext).toBe("png")
  })

  it("refuses a page that is not an image", async () => {
    const html = new TextEncoder().encode("<!doctype html><html><body>not an image at all</body></html>")
    const result = await fetchRemoteImage(new URL("https://images.example.com/a.png"), fakeFetch(200, html))
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(415)
  })

  it("refuses an oversized file from its declared length", async () => {
    const result = await fetchRemoteImage(
      new URL("https://images.example.com/a.png"),
      fakeFetch(200, PNG_BYTES, { "content-length": String(IMPORT_MAX_BYTES + 1) }),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(413)
  })

  it("follows a redirect to a public host", async () => {
    let call = 0
    const impl = (async () => {
      call += 1
      if (call === 1) return new Response(null, { status: 302, headers: { location: "https://cdn.example.com/b.png" } })
      return new Response(new Blob([PNG_BYTES as unknown as BlobPart]), { status: 200 })
    }) as unknown as typeof fetch
    const result = await fetchRemoteImage(new URL("https://images.example.com/a.png"), impl)
    expect(result.ok).toBe(true)
  })

  it("refuses a redirect into a private address", async () => {
    const impl = (async () =>
      new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } })) as unknown as typeof fetch
    const result = await fetchRemoteImage(new URL("https://images.example.com/a.png"), impl)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(400)
  })

  it("gives up on a redirect loop", async () => {
    const impl = (async () =>
      new Response(null, { status: 302, headers: { location: "https://images.example.com/a.png" } })) as unknown as typeof fetch
    const result = await fetchRemoteImage(new URL("https://images.example.com/a.png"), impl)
    expect(result.ok).toBe(false)
  })

  it("reports a failed request without throwing", async () => {
    const impl = (async () => {
      throw new Error("boom")
    }) as unknown as typeof fetch
    const result = await fetchRemoteImage(new URL("https://images.example.com/a.png"), impl)
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.status).toBe(502)
  })
})
