import { describe, expect, it } from "vitest"
import { studioSchema } from "@/lib/studio/schema"
import {
  validateStudioDoc,
  isAllowedImageSrc,
  isAllowedLinkHref,
  stripTrackingParams,
  sanitizeLinkTitle,
  LIMITS,
} from "@/lib/studio/validate"
import { normalizeDoc, normalizeStoredDoc } from "@/lib/studio/normalize"

const doc = (content: unknown[]) => ({ type: "doc", content })
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })
const linkedPara = (href: string, attrs: Record<string, unknown>) => ({
  type: "paragraph",
  content: [{ type: "text", text: "a link", marks: [{ type: "link", attrs: { href, ...attrs } }] }],
})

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
    expect(issuesOf(doc([{ type: "iframe", attrs: { src: "https://evil.test" } }]))[0]).toMatch(/does not support/)
  })

  it("rejects an unknown mark type", () => {
    expect(
      issuesOf(doc([{ type: "paragraph", content: [{ type: "text", text: "x", marks: [{ type: "blink" }] }] }]))[0],
    ).toMatch(/formatting this editor does not support/)
  })

  it("rejects an attribute that is not in the allowlist", () => {
    const result = validateStudioDoc(
      doc([{ type: "callout", attrs: { kind: "info", onclick: "alert(1)" }, content: [para("hi")] }]),
    )
    expect(result.ok).toBe(false)
    if (!result.ok) expect(result.issues[0].message).toContain('unsupported setting "onclick"')
  })

  it("rejects a javascript: link", () => {
    expect(issuesOf(doc([linkedPara("javascript:alert(1)", {})]))[0]).toMatch(/points somewhere we do not allow/)
  })

  it("rejects a data: link", () => {
    expect(issuesOf(doc([linkedPara("data:text/html,<script>", {})]))[0]).toMatch(/points somewhere we do not allow/)
  })

  it("rejects an image from a host we do not own", () => {
    expect(
      issuesOf(
        doc([{ type: "image", attrs: { src: "https://evil.example/pixel.png", alt: "x", credit: "y" } }]),
      )[0],
    ).toMatch(/is not hosted on OtakuNaija/)
  })

  it("allows an image with no alt or credit through the schema; the checks refuse it", () => {
    const result = validateStudioDoc(
      doc([{ type: "image", attrs: { src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "", credit: "" } }]),
    )
    expect(result.ok).toBe(true)
  })

  it("rejects script and onerror strings in text", () => {
    expect(issuesOf(doc([para("<script>alert(1)</script>")]))[0]).toMatch(/looks like code/)
    expect(issuesOf(doc([para("<img src=x onerror=alert(1)>")]))[0]).toMatch(/looks like code/)
  })

  it("rejects a document over the size cap", () => {
    const big = doc([para("x".repeat(LIMITS.maxBytes))])
    expect(issuesOf(big)[0]).toMatch(/over the 400 KB limit/)
  })

  it("rejects a depth bomb", () => {
    let node: Record<string, unknown> = para("deep")
    for (let index = 0; index < 20; index += 1) {
      node = { type: "blockquote", content: [node] }
    }
    expect(issuesOf(doc([node]))[0]).toMatch(/nested too deeply/)
  })

  it("rejects more than 200 images", () => {
    const images = Array.from({ length: 201 }, () => ({
      type: "image",
      attrs: { src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "a", credit: "c" },
    }))
    expect(issuesOf(doc(images))[0]).toMatch(/too many images/)
  })

  it("rejects more than 50 citations", () => {
    const items = Array.from({ length: 51 }, (_, index) => ({ label: `s${index}`, url: "https://example.com" }))
    expect(issuesOf(doc([{ type: "citationsList", attrs: { items } }]))[0]).toMatch(/too many sources/)
  })

  it("rejects a non-https citation url", () => {
    expect(
      issuesOf(doc([{ type: "citationsList", attrs: { items: [{ label: "x", url: "http://example.com" }] } }]))[0],
    ).toMatch(/must be an https link/)
  })

  it("rejects an h1 in the body", () => {
    expect(issuesOf(doc([{ type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "x" }] }]))[0]).toMatch(
      /must be a subheading/,
    )
  })

  it("rejects an embed provider that is not on the allowlist", () => {
    expect(issuesOf(doc([{ type: "embed", attrs: { provider: "vimeo", id: "abc" } }]))[0]).toMatch(/provider we do not embed/)
  })

  it("rejects an embed id that is not an id", () => {
    expect(
      issuesOf(doc([{ type: "embed", attrs: { provider: "youtube", id: "https://evil.test/x" } }]))[0],
    ).toMatch(/valid video or post id/)
  })

  it("rejects a non-object document", () => {
    expect(issuesOf("nope")[0]).toMatch(/could not be read/)
    expect(issuesOf(null)[0]).toMatch(/could not be read/)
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
    // A newline or NUL smuggled into a scheme is not a valid link.
    expect(isAllowedLinkHref("java\nscript:alert(1)")).toBe(false)
  })

  it("strips tracking parameters", () => {
    expect(stripTrackingParams("https://example.com/a?utm_source=x&fbclid=1&id=7")).toBe("https://example.com/a?id=7")
  })
})

// ---------------------------------------------------------------------------
// Prompt 52, bug 1.1: a link from TipTap (or a paste) carries `title: null` and
// used to make the whole article unsubmittable.
// ---------------------------------------------------------------------------
describe("link title (bug 1.1)", () => {
  it("accepts a link whose title is null", () => {
    expect(validateStudioDoc(doc([linkedPara("https://example.com", { title: null })])).ok).toBe(true)
  })

  it("accepts a link whose title is a string", () => {
    expect(validateStudioDoc(doc([linkedPara("https://example.com", { title: "x" })])).ok).toBe(true)
  })

  it("accepts a link with a class and a title", () => {
    expect(validateStudioDoc(doc([linkedPara("https://example.com", { class: "footnote", title: "A source" })])).ok).toBe(true)
  })

  it("accepts a link title up to 200 characters and rejects longer", () => {
    expect(validateStudioDoc(doc([linkedPara("https://example.com", { title: "a".repeat(200) })])).ok).toBe(true)
    expect(issuesOf(doc([linkedPara("https://example.com", { title: "a".repeat(201) })])).join(" ")).toMatch(
      /longer than 200 characters/,
    )
  })

  it("rejects a non-string link title", () => {
    expect(issuesOf(doc([linkedPara("https://example.com", { title: { evil: true } })])).join(" ")).toMatch(
      /title must be text/,
    )
  })

  it("still rejects a genuinely unknown link attribute", () => {
    expect(issuesOf(doc([linkedPara("https://example.com", { onclick: "alert(1)" })])).join(" ")).toMatch(
      /unsupported setting "onclick"/,
    )
  })

  it("still rejects hostile link attributes", () => {
    expect(issuesOf(doc([linkedPara("javascript:alert(1)", { target: "_self", onmouseover: "x" })])).join(" ")).toMatch(
      /points somewhere we do not allow|unsupported setting "onmouseover"/,
    )
  })

  it("sanitises a link title", () => {
    expect(sanitizeLinkTitle("  a\n\tb  ")).toBe("a b")
    expect(sanitizeLinkTitle("x".repeat(300)).length).toBe(200)
  })

  it("submits a draft saved in the old shape, without the writer touching it", () => {
    // Exactly what was stored before Prompt 52: a paragraph whose first child is
    // a text node with a link mark carrying `title: null` and the extension's
    // own rel/target defaults.
    const stored = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            {
              type: "text",
              text: "Read more",
              marks: [
                {
                  type: "link",
                  attrs: { href: "https://example.com", target: "_blank", rel: "nofollow ugc noopener", class: null, title: null },
                },
              ],
            },
          ],
        },
      ],
    }
    const normalised = normalizeStoredDoc(stored) as Record<string, unknown>
    const result = validateStudioDoc(normalised)
    expect(result.ok).toBe(true)
    if (result.ok) {
      const mark = (result.doc as { content: { content: { marks: { attrs: Record<string, unknown> }[] }[] }[] }).content[0]
        .content[0].marks[0]
      expect(mark.attrs).toEqual({ href: "https://example.com" })
    }
  })

  it("names the block and its position instead of a JSON path", () => {
    // 12 paragraphs, the 12th holding the bad link: the writer is told
    // "Paragraph 12", and the editor is told which top-level block to scroll to.
    const blocks = Array.from({ length: 11 }, (_, index) => para(`Paragraph ${index + 1}`))
    blocks.push(linkedPara("https://example.com", { onclick: "alert(1)" }))
    const result = validateStudioDoc(doc(blocks))
    expect(result.ok).toBe(false)
    if (!result.ok) {
      expect(result.issues[0].message).toContain("Paragraph 12")
      expect(result.issues[0].message).toContain('unsupported setting "onclick"')
      expect(result.issues[0].locate).toBe(11)
      // The raw path never reaches the writer.
      expect(result.issues[0].message).not.toContain(".content[")
    }
  })
})

describe("normalisation", () => {
  it("drops null, empty and default-valued attributes", () => {
    const input = {
      type: "doc",
      content: [
        {
          type: "image",
          attrs: { src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "", credit: null, width: null, title: "" },
        },
        { type: "callout", attrs: { kind: "info" }, content: [para("x")] },
      ],
    }
    const out = normalizeDoc(input) as { content: { attrs?: Record<string, unknown> }[] }
    expect(out.content[0].attrs).toEqual({ src: "https://res.cloudinary.com/demo/image/upload/a.png" })
    // `kind: "info"` is the schema default, so it is dropped and re-filled by the schema.
    expect(out.content[1].attrs).toBeUndefined()
  })

  it("trims attribute strings but never the text itself", () => {
    const out = normalizeDoc({
      type: "doc",
      content: [
        { type: "image", attrs: { src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "  A cat  " } },
        // Text nodes keep their spaces: trimming them would join words across
        // adjacent nodes ("Hello " + "world" -> "Helloworld").
        { type: "paragraph", content: [{ type: "text", text: "  hi  " }] },
      ],
    }) as { content: { attrs?: Record<string, unknown>; content?: { text: string }[] }[] }
    expect(out.content[0].attrs).toEqual({ src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "A cat" })
    expect(out.content[1].content?.[0].text).toBe("  hi  ")
  })

  it("keeps a non-default attribute", () => {
    const out = normalizeDoc({ type: "doc", content: [{ type: "heading", attrs: { level: 3 }, content: [] }] }) as {
      content: { attrs?: Record<string, unknown> }[]
    }
    expect(out.content[0].attrs).toEqual({ level: 3 })
  })

  it("is idempotent", () => {
    const input = { type: "doc", content: [linkedPara("https://example.com", { title: null, target: "_blank" })] }
    const once = normalizeDoc(input)
    expect(normalizeDoc(once)).toEqual(once)
  })

  it("returns unreadable input untouched so validation reports it", () => {
    expect(normalizeStoredDoc(null)).toBe(null)
    expect(normalizeStoredDoc("nope")).toBe("nope")
  })
})

// Anything the shared schema can produce must validate, or the editor will
// refuse to save its own documents. This is the generic guard for that class of
// mismatch: the Table extension's default `align` attribute was rejected by an
// earlier version of the allowlist.
describe("documents the editor can produce", () => {
  it("validates a document round-tripped through the schema", () => {
    const sample = {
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
    const normalised = studioSchema.nodeFromJSON(sample).toJSON()
    const result = validateStudioDoc(normalised)
    expect(result.ok).toBe(true)
  })

  it("validates a link the schema round-trips (it carries rel/target/title)", () => {
    const sample = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "link", marks: [{ type: "link", attrs: { href: "https://example.com", target: "_blank", rel: "nofollow ugc noopener", class: null } }] },
          ],
        },
      ],
    }
    const roundTripped = studioSchema.nodeFromJSON(sample).toJSON()
    const result = validateStudioDoc(roundTripped)
    expect(result.ok).toBe(true)
  })
})
