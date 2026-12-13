/**
 * The three new blocks (prompt 54 Part 2.4), tested at the layer that matters:
 * the document schema, the server validator and the markdown projection.
 *
 * The renderer itself is covered by the browser drive in scripts/verify and by
 * the schema round-trip here, because a node that the schema accepts and the
 * validator accepts is the same node the renderer switches on.
 */
import { describe, expect, it } from "vitest"
import { studioSchema } from "@/lib/studio/schema"
import { validateStudioDoc } from "@/lib/studio/validate"
import { docToMarkdown, markdownToDoc } from "@/lib/studio/serialize-markdown"

function doc(...content: unknown[]) {
  return { type: "doc", content }
}

const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })

const compare = {
  type: "imageCompare",
  attrs: {
    title: "Tokyo Ghoul, TV vs Blu-ray",
    beforeSrc: "https://res.cloudinary.com/demo/image/upload/before.jpg",
    beforeAlt: "The TV broadcast frame, washed out",
    beforeCredit: "Studio Pierrot",
    beforeLabel: "TV",
    afterSrc: "https://res.cloudinary.com/demo/image/upload/after.jpg",
    afterAlt: "The Blu-ray frame, corrected",
    afterCredit: "Studio Pierrot",
    afterLabel: "Blu-ray",
  },
}

describe("imageCompare", () => {
  it("is accepted by the schema and the validator", () => {
    const input = doc(paragraph("Before and after."), compare)
    expect(studioSchema.nodeFromJSON(input)).toBeTruthy()
    const result = validateStudioDoc(input)
    expect(result.ok).toBe(true)
  })

  it("refuses a frame with no alt text", () => {
    const input = doc({
      ...compare,
      attrs: { ...compare.attrs, afterAlt: "" },
    })
    const result = validateStudioDoc(input)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0].code).toBe("image_compare_alt")
    // The message names which side, because "add alt text" is useless when
    // there are two pictures.
    expect(result.issues[0].message).toContain("after")
  })

  it("refuses a frame with no credit", () => {
    const input = doc({ ...compare, attrs: { ...compare.attrs, beforeCredit: "" } })
    const result = validateStudioDoc(input)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0].code).toBe("image_compare_credit")
  })

  it("refuses a picture that is not on an allowed host", () => {
    const input = doc({
      ...compare,
      attrs: { ...compare.attrs, beforeSrc: "https://example.com/frame.jpg" },
    })
    const result = validateStudioDoc(input)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0].code).toBe("image_compare_host")
  })

  it("projects to markdown as both pictures with their labels and credits", () => {
    const markdown = docToMarkdown(doc(compare))
    expect(markdown).toContain("TV: The TV broadcast frame, washed out")
    expect(markdown).toContain("Blu-ray: The Blu-ray frame, corrected")
    expect(markdown).toContain("*TV: Studio Pierrot*")
    expect(markdown).toContain("*Blu-ray: Studio Pierrot*")
  })
})

describe("ruby", () => {
  const rubyDoc = doc({
    type: "paragraph",
    content: [
      { type: "text", text: "The studio is in " },
      { type: "text", text: "東京", marks: [{ type: "ruby", attrs: { reading: "とうきょう" } }] },
      { type: "text", text: "." },
    ],
  })

  it("is accepted with a reading", () => {
    expect(validateStudioDoc(rubyDoc).ok).toBe(true)
  })

  it("refuses a ruby mark with no reading", () => {
    const input = doc({
      type: "paragraph",
      content: [{ type: "text", text: "東京", marks: [{ type: "ruby", attrs: {} }] }],
    })
    const result = validateStudioDoc(input)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0].code).toBe("ruby_reading")
  })

  it("projects to markdown as base (reading)", () => {
    const markdown = docToMarkdown(rubyDoc)
    expect(markdown).toContain("東京 (とうきょう)")
  })

  it("does not leak the reading into the plain-text projection twice", () => {
    const markdown = docToMarkdown(rubyDoc)
    expect(markdown.match(/とうきょう/g)?.length).toBe(1)
  })
})

describe("the sortable table", () => {
  const table = (sortable: boolean) =>
    doc(
      paragraph("Rankings."),
      {
        type: "table",
        attrs: sortable ? { sortable: true } : {},
        content: [
          {
            type: "tableRow",
            content: [
              { type: "tableHeader", content: [paragraph("Title")] },
              { type: "tableHeader", content: [paragraph("Score")] },
            ],
          },
          {
            type: "tableRow",
            content: [
              { type: "tableCell", content: [paragraph("Frieren")] },
              { type: "tableCell", content: [paragraph("9")] },
            ],
          },
        ],
      },
    )

  it("accepts the sortable attribute and still projects to a pipe table", () => {
    const result = validateStudioDoc(table(true))
    expect(result.ok).toBe(true)
    const markdown = docToMarkdown(table(true))
    expect(markdown).toContain("| Title | Score |")
    expect(markdown).toContain("| Frieren | 9 |")
  })

  it("keeps a plain table working", () => {
    expect(validateStudioDoc(table(false)).ok).toBe(true)
  })

  it("refuses a non-boolean sortable value", () => {
    const broken = table(true)
    const row = (broken.content[1] as { attrs: Record<string, unknown> }).attrs
    row.sortable = "yes"
    const result = validateStudioDoc(broken)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.issues[0].code).toBe("table_sortable")
  })

  it("round-trips through markdown as a plain table (sorting is not expressible)", () => {
    const markdown = docToMarkdown(table(true))
    const back = markdownToDoc(markdown) as { content?: { type?: string }[] }
    const types = (back.content ?? []).map((node) => node.type)
    expect(types).toContain("table")
  })
})
