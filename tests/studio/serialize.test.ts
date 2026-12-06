import { describe, expect, it } from "vitest"
import { docToMarkdown, markdownToDoc, isLosslessMarkdownRoundTrip } from "@/lib/studio/serialize-markdown"
import { validateStudioDoc } from "@/lib/studio/validate"

const doc = (content: unknown[]) => ({ type: "doc", content })

describe("markdown serialisation", () => {
  it("keeps the structure of the ordinary nodes", () => {
    const json = doc([
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "What we know" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Some " },
          { type: "text", marks: [{ type: "bold" }], text: "bold" },
          { type: "text", text: " and " },
          { type: "text", marks: [{ type: "italic" }], text: "italic" },
          { type: "text", text: " and " },
          { type: "text", marks: [{ type: "code" }], text: "code" },
          { type: "text", text: "." },
        ],
      },
      {
        type: "bulletList",
        content: [
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "one" }] }] },
          { type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "two" }] }] },
        ],
      },
      {
        type: "orderedList",
        content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "first" }] }] }],
      },
      { type: "blockquote", content: [{ type: "paragraph", content: [{ type: "text", text: "quoted" }] }] },
      { type: "codeBlock", attrs: { language: "ts" }, content: [{ type: "text", text: "const x = 1" }] },
      { type: "horizontalRule" },
    ])

    const markdown = docToMarkdown(json)

    expect(markdown).toContain("## What we know")
    expect(markdown).toContain("**bold**")
    expect(markdown).toContain("*italic*")
    expect(markdown).toContain("`code`")
    expect(markdown).toContain("- one")
    expect(markdown).toContain("1. first")
    expect(markdown).toContain("> quoted")
    expect(markdown).toContain("```ts")
    expect(markdown).toContain("---")
  })

  it("serialises nodes without a markdown equivalent to the nearest safe markdown", () => {
    const markdown = docToMarkdown(
      doc([
        {
          type: "callout",
          attrs: { kind: "warning" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "Careful" }] }],
        },
        {
          type: "spoilerBlock",
          attrs: { label: "Ending" },
          content: [{ type: "paragraph", content: [{ type: "text", text: "He dies" }] }],
        },
        { type: "embed", attrs: { provider: "youtube", id: "dQw4w9WgXcQ" } },
        {
          type: "citationsList",
          attrs: { items: [{ label: "ANN", url: "https://www.animenewsnetwork.com/x" }] },
        },
      ]),
    )

    expect(markdown).toContain("> **Warning:**")
    expect(markdown).toContain("> **Spoiler: Ending**")
    expect(markdown).toContain("[Embedded youtube post](https://www.youtube.com/watch?v=dQw4w9WgXcQ)")
    expect(markdown).toContain("[^1]: ANN — https://www.animenewsnetwork.com/x")
    // No raw HTML, ever.
    expect(markdown).not.toContain("<details")
    expect(markdown).not.toContain("<div")
  })

  it("serialises tables as GFM", () => {
    const markdown = docToMarkdown(
      doc([
        {
          type: "table",
          content: [
            {
              type: "tableRow",
              content: [
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Season" }] }] },
                { type: "tableHeader", content: [{ type: "paragraph", content: [{ type: "text", text: "Episodes" }] }] },
              ],
            },
            {
              type: "tableRow",
              content: [
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "One" }] }] },
                { type: "tableCell", content: [{ type: "paragraph", content: [{ type: "text", text: "12" }] }] },
              ],
            },
          ],
        },
      ]),
    )
    expect(markdown).toContain("| Season | Episodes |")
    expect(markdown).toContain("| --- | --- |")
    expect(markdown).toContain("| One | 12 |")
  })

  it("round-trips JSON -> markdown -> JSON for the core nodes", () => {
    const original = doc([
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Title" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "Plain and " },
          { type: "text", marks: [{ type: "bold" }], text: "bold" },
          { type: "text", text: " and " },
          { type: "text", marks: [{ type: "link", attrs: { href: "https://example.com/a" } }], text: "a link" },
        ],
      },
      {
        type: "bulletList",
        content: [{ type: "listItem", content: [{ type: "paragraph", content: [{ type: "text", text: "item" }] }] }],
      },
    ])

    const back = markdownToDoc(docToMarkdown(original))
    expect(JSON.stringify(back)).toContain('"heading"')
    expect(JSON.stringify(back)).toContain('"bold"')
    expect(JSON.stringify(back)).toContain("https://example.com/a")
    // And the markdown is stable the second time round.
    expect(docToMarkdown(back).trim()).toBe(docToMarkdown(original).trim())
  })

  it("parses back what it writes for markdown with no studio-only nodes", () => {
    const markdown = [
      "## A heading",
      "",
      "A paragraph with **bold**, *italic* and a [link](https://example.com).",
      "",
      "- one",
      "- two",
      "",
      "> a quote",
      "",
      "```js",
      "const a = 1",
      "```",
      "",
    ].join("\n")
    expect(isLosslessMarkdownRoundTrip(markdown)).toBe(true)
  })

  it("reports a lossy round trip instead of pretending", () => {
    // An h1 is downshifted to h2 (the article title is the h1), so the
    // conversion changes the document and the caller is told.
    expect(isLosslessMarkdownRoundTrip("# A title\n\nBody.\n")).toBe(false)
  })

  it("keeps raw HTML inert, and the validator refuses to save it", () => {
    const parsed = markdownToDoc("<script>alert(1)</script>\n\n<img src=x onerror=alert(1)>\n")
    const json = JSON.stringify(parsed)
    // It survives only as text inside paragraphs, never as a node or attribute.
    expect(json).not.toContain('"type":"html')
    expect(json).not.toContain('"attrs"')
    expect(validateStudioDoc(parsed).ok).toBe(false)
  })

  it("validates the markdown it produced", () => {
    const parsed = markdownToDoc("## Hi\n\nBody text.\n\n- one\n")
    expect(validateStudioDoc(parsed).ok).toBe(true)
  })
})
