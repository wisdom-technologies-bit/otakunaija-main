import { describe, expect, it } from "vitest"
import { studioSchema } from "@/lib/studio/schema"
import { validateStudioDoc, isAllowedImageSrc, isAllowedLinkHref, stripTrackingParams, LIMITS } from "@/lib/studio/validate"

const doc = (content: unknown[]) => ({ type: "doc", content })
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })

function issuesOf(input: unknown): string[] {
  const result = validateStudioDoc(input)
  return result.ok ? [] : result.issues.map((issue) => issue.message)
}

describe("studio document validation", () => {
  it("accepts a normal document", () => {
    const result = validateStudioDoc(
      doc([
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Hello" }] },
        para("Some words."),
      ]),
    )
    expect(result.ok).toBe(true)
    if (result.ok) expect(result.wordCount).toBe(3)
  })

  it("rejects an unknown node type", () => {
    expect(issuesOf(doc([{ type: "iframe", attrs: { src: "https://evil.test" } }]))[0]).toMatch(/Unknown node type/)
  })

  it("rejects an unknown mark type", () => {
    expect(
      issuesOf(doc([{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "blink" }] }] }]))[0],
    ).toMatch(/Unknown mark type/)
  })

  it("rejects an attribute that is not in the allowlist", () => {
    const result = validateStudioDoc(
      doc([{ type: "callout", attrs: { kind: "info", onclick: "alert(1)" }, content: [para("hi")] }]),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0].message).toContain('Attribute "onclick" is not allowed')
  })

  it("rejects a javascript: link", () => {
    expect(
      issuesOf(
        doc([
          {
            type: "paragraph",
            content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "javascript:alert(1)" } }] }],
          },
        ]),
      )[0],
    ).toMatch(/Link protocol is not allowed/)
  })

  it("rejects a data: link", () => {
    expect(
      issuesOf(
        doc([
          {
            type: "paragraph",
            content: [{ type: "text", text: "x", marks: [{ type: "link", attrs: { href: "data:text/html,<script>" } }] }],
          },
        ]),
      )[0],
    ).toMatch(/Link protocol is not allowed/)
  })

  it("rejects an image from a host we do not own", () => {
    expect(
      issuesOf(
        doc([
          {
            type: "image",
            attrs: { src: "https://evil.example/pixel.png", alt: "x", credit: "y" },
          },
        ]),
      )[0],
    ).toMatch(/Image host is not allowed/)
  })

  it("rejects an image with no alt or credit only through the checks, not the schema", () => {
    const result = validateStudioDoc(
      doc([{ type: "image", attrs: { src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "", credit: "" } }]),
    )
    // The schema allows it (a fresh insert); the blocking checks refuse it at submit.
    expect(result.ok).toBe(true)
  })

  it("rejects script and onerror strings in text", () => {
    expect(issuesOf(doc([para("<script>alert(1)</script>")]))[0]).toMatch(/executable markup/)
    expect(issuesOf(doc([para("<img src=x onerror=alert(1)>")]))[0]).toMatch(/executable markup/)
  })

  it("rejects a document over the size cap", () => {
    const big = doc([para("x".repeat(LIMITS.maxBytes))])
    expect(issuesOf(big)[0]).toMatch(/limit is 400 KB/)
  })

  it("rejects a depth bomb", () => {
    let node: Record<string, unknown> = para("deep")
    for (let index = 0; index < 20; index += 1) {
      node = { type: "blockquote", content: [node] }
    }
    expect(issuesOf(doc([node]))[0]).toMatch(/Nesting deeper/)
  })

  it("rejects more than 200 images", () => {
    const images = Array.from({ length: 201 }, () => ({
      type: "image",
      attrs: { src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "a", credit: "c" },
    }))
    expect(issuesOf(doc(images))[0]).toMatch(/More than 200 images/)
  })

  it("rejects more than 50 citations", () => {
    const items = Array.from({ length: 51 }, (_, index) => ({ label: `s${index}`, url: "https://example.com" }))
    expect(issuesOf(doc([{ type: "citationsList", attrs: { items } }]))[0]).toMatch(/More than 50 citations/)
  })

  it("rejects a non-https citation url", () => {
    expect(
      issuesOf(doc([{ type: "citationsList", attrs: { items: [{ label: "x", url: "http://example.com" }] } }]))[0],
    ).toMatch(/Citation url must be https/)
  })

  it("rejects an h1 in the body", () => {
    expect(issuesOf(doc([{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "x" }] }]))[0]).toMatch(
      /Only h2 and h3/,
    )
  })

  it("rejects an embed provider that is not on the allowlist", () => {
    expect(issuesOf(doc([{ type: "embed", attrs: { provider: "vimeo", id: "abc" } }]))[0]).toMatch(/Embed provider/)
  })

  it("rejects an embed id that is not an id", () => {
    expect(
      issuesOf(doc([{ type: "embed", attrs: { provider: "youtube", id: "https://evil.test/x" } }]))[0],
    ).toMatch(/Embed id/)
  })

  it("rejects a non-object document", () => {
    expect(issuesOf("nope")[0]).toMatch(/must be an object/)
    expect(issuesOf(null)[0]).toMatch(/must be an object/)
  })

  it("accepts only our image hosts", () => {
    expect(isAllowedImageSrc("https://res.cloudinary.com/demo/image/upload/a.png")).toBe(true)
    expect(isAllowedImageSrc("https://cdn.otakunaija.name.ng/a.png")).toBe(true)
    expect(isAllowedImageSrc("http://res.cloudinary.com/a.png")).toBe(false)
    expect(isAllowedImageSrc("https://res.cloudinary.com.evil.test/a.png")).toBe(false)
    expect(isAllowedImageSrc("javascript:alert(1)")).toBe(false)
  })

  it("accepts only https, mailto, internal and anchor links", () => {
    expect(isAllowedLinkHref("https://example.com")).toBe(true)
    expect(isAllowedLinkHref("mailto:hi@example.com")).toBe(true)
    expect(isAllowedLinkHref("/blog")).toBe(true)
    expect(isAllowedLinkHref("#section")).toBe(true)
    expect(isAllowedLinkHref("http://example.com")).toBe(false)
    expect(isAllowedLinkHref("javascript:alert(1)")).toBe(false)
  })

  it("strips tracking parameters", () => {
    expect(stripTrackingParams("https://example.com/a?utm_source=x&fbclid=1&id=7")).toBe("https://example.com/a?id=7")
  })
})

// Anything the shared schema can produce must validate, or the editor will
// refuse to save its own documents. This is the generic guard for that class of
// mismatch: the Table extension's default `align` attribute was rejected by an
// earlier version of the allowlist.
describe("documents the editor can produce", () => {
  it("validates a document round-tripped through the schema", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Heading" }] },
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "A" }] }] },
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "B" }] }] },
              ],
            },
            {
              type: "tableRow",
              content: [
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "1" }] }] },
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "2" }] }] },
              ],
            },
          ],
        },
        { type: "callout", attrs: { kind: "tip" }, content: [{ type: "paragraph", content: [{ type: "text", text: "Tip" }] }] },
      ],
    }
    const normalised = studioSchema.nodeFromJSON(doc).toJSON()
    const result = validateStudioDoc(normalised)
    expect(result.ok).toBe(true)
  })
})
