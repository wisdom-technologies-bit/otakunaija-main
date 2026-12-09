import { describe, expect, it } from "vitest"
import { documentSections, moveSection, sectionAt } from "@/lib/studio/outline"
import type { StudioDoc } from "@/lib/studio/schema"

/**
 * Prompt 52, 2.4: the outline's idea of a section.
 *
 * The whole feature rests on one rule: a section is a heading plus everything
 * under it until the next heading of the same or higher level. If that is
 * wrong, dragging a section tears a subsection off its parent, so it is tested
 * directly rather than through the UI.
 */

const doc = (content: unknown[]): StudioDoc => ({ type: "doc", content } as StudioDoc)
const p = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })
const h = (level: 2 | 3 | 4, text: string) => ({ type: `h${level}`, attrs: { level }, content: [{ type: "text", text }] })

describe("documentSections", () => {
  it("groups a heading with its body", () => {
    const sections = documentSections(doc([h(2, "One"), p("alpha beta"), h(2, "Two"), p("gamma")]))
    expect(sections.map((section) => section.title)).toEqual(["One", "Two"])
    expect(sections[0]).toMatchObject({ index: 0, end: 1, level: 2, words: 2 })
    expect(sections[1]).toMatchObject({ index: 2, end: 3, words: 1 })
  })

  it("keeps a subsection inside its parent", () => {
    const sections = documentSections(doc([h(2, "Parent"), h(3, "Child"), p("body")]))
    expect(sections.map((section) => section.title)).toEqual(["Parent", "Child"])
    // The parent still owns only the heading itself; the child owns its body.
    expect(sections[0].end).toBe(0)
    expect(sections[1].end).toBe(2)
  })

  it("gives content before the first heading its own section", () => {
    const sections = documentSections(doc([p("lede"), h(2, "One"), p("body")]))
    expect(sections[0]).toMatchObject({ index: -1, title: "Opening", end: 0, movable: false })
    expect(sections[1].title).toBe("One")
  })

  it("handles a document with no headings at all", () => {
    const sections = documentSections(doc([p("only body")]))
    expect(sections).toHaveLength(1)
    expect(sections[0]).toMatchObject({ title: "Opening", level: 0 })
  })

  it("handles an empty document", () => {
    expect(documentSections(doc([]))).toEqual([])
    expect(documentSections(null)).toEqual([])
  })

  it("names an empty heading rather than showing a blank row", () => {
    const sections = documentSections(doc([{ type: "h2", attrs: { level: 2 } }]))
    expect(sections[0].title).toBe("Untitled heading")
  })
})

describe("heading shapes", () => {
  it("reads Tiptap's heading node as well as h2", () => {
    const tiptap = doc([
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "From Tiptap" }] },
      p("body"),
      h(3, "From markdown"),
    ])
    expect(documentSections(tiptap).map((section) => [section.title, section.level])).toEqual([
      ["From Tiptap", 2],
      ["From markdown", 3],
    ])
  })

  it("treats a heading with no level as an h2", () => {
    const sections = documentSections(doc([{ type: "heading", content: [{ type: "text", text: "No level" }] }]))
    expect(sections[0]).toMatchObject({ level: 2, title: "No level" })
  })
})

describe("moveSection", () => {
  const source = doc([p("lede"), h(2, "A"), p("a body"), h(2, "B"), p("b body")])

  it("moves a heading and its body together", () => {
    const moved = moveSection(source, 2, 1)
    expect(moved).not.toBeNull()
    const sections = documentSections(doc(moved ?? []))
    expect(sections.map((section) => section.title)).toEqual(["Opening", "B", "A"])
    // A's body travelled with A.
    const flat = (moved ?? []) as { content?: { text?: string }[] }[]
    const aIndex = flat.findIndex((node) => node.content?.[0]?.text === "A")
    expect(flat[aIndex + 1]?.content?.[0]?.text).toBe("a body")
  })

  it("moves a section up to just below the opening words", () => {
    const moved = moveSection(source, 2, 0)
    const sections = documentSections(doc(moved ?? []))
    expect(sections.map((section) => section.title)).toEqual(["Opening", "B", "A"])
  })

  it("keeps the opening words pinned: they cannot be moved or displaced", () => {
    expect(moveSection(source, 0, 2)).toBeNull()
    const sections = documentSections(source)
    expect(sections[0].movable).toBe(false)
    expect(sections[1].movable).toBe(true)
  })

  it("returns null when the move would change nothing", () => {
    expect(moveSection(source, 1, 1)).toBeNull()
    expect(moveSection(source, -1, 0)).toBeNull()
    expect(moveSection(source, 0, 9)).toBeNull()
  })

  it("does not lose or duplicate a node", () => {
    const before = ((source as unknown as { content: unknown[] }).content ?? []).length
    const moved = moveSection(source, 1, 2)
    expect(moved).toHaveLength(before)
  })
})

describe("sectionAt", () => {
  it("finds the section containing a position", () => {
    const source = doc([h(2, "A"), p("a"), h(2, "B"), p("b")])
    expect(sectionAt(source, 0)?.title).toBe("A")
    expect(sectionAt(source, 1)?.title).toBe("A")
    expect(sectionAt(source, 3)?.title).toBe("B")
  })
})
