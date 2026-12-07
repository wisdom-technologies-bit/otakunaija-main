import { describe, expect, it } from "vitest"
import { runChecks, fleschReadingEase, type CheckMeta } from "@/lib/studio/checks"

const meta = (overrides: Partial<CheckMeta> = {}): CheckMeta => ({
  title: "Solo Leveling season three: everything we know",
  excerpt:
    "Everything confirmed about a possible third season of Solo Leveling, from the studio and staff to the story arcs the anime has not reached yet.",
  category: "Shonen",
  tags: [],
  coverImage: "https://res.cloudinary.com/demo/image/upload/cover.png",
  coverAlt: "Sung Jinwoo",
  coverCredit: "A-1 Pictures",
  sources: [{ url: "https://www.animenewsnetwork.com/x", label: "ANN" }],
  role: "contributor",
  ...overrides,
})

const longBody = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "What we know" }] },
    { type: "paragraph", content: [{ type: "text", text: Array.from({ length: 320 }, () => "word").join(" ") }] },
  ],
}

describe("pre-publish checks", () => {
  it("passes a clean article", () => {
    const report = runChecks(longBody, meta())
    expect(report.blocking).toEqual([])
    expect(report.canSubmit).toBe(true)
  })

  it("blocks a short title and a short excerpt", () => {
    const report = runChecks(longBody, meta({ title: "Too short", excerpt: "Nope." }))
    expect(report.blocking.map((f) => f.id)).toContain("title-length")
    expect(report.blocking.map((f) => f.id)).toContain("excerpt-length")
    expect(report.canSubmit).toBe(false)
  })

  it("blocks a missing category and cover", () => {
    const report = runChecks(longBody, meta({ category: "", coverImage: "" }))
    expect(report.blocking.map((f) => f.id)).toEqual(expect.arrayContaining(["category", "cover-missing"]))
  })

  it("blocks a cover without alt or credit", () => {
    const report = runChecks(longBody, meta({ coverAlt: "", coverCredit: "" }))
    expect(report.blocking.map((f) => f.id)).toEqual(expect.arrayContaining(["cover-alt", "cover-credit"]))
  })

  it("blocks an article under 300 words", () => {
    const report = runChecks({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "short" }] }] }, meta())
    expect(report.blocking.map((f) => f.id)).toContain("min-words")
  })

  it("blocks an image without alt or credit, and locates it", () => {
    const doc = {
      type: "doc",
      content: [
        ...longBody.content,
        { type: "image", attrs: { src: "https://res.cloudinary.com/demo/image/upload/a.png", alt: "", credit: "" } },
      ],
    }
    const report = runChecks(doc, meta())
    const ids = report.blocking.map((f) => f.id)
    expect(ids).toContain("image-alt")
    expect(ids).toContain("image-credit")
    expect(report.blocking.find((f) => f.id === "image-alt")?.locate).toBeTypeOf("number")
  })

  it("blocks an image from a host we do not own", () => {
    const doc = {
      type: "doc",
      content: [
        ...longBody.content,
        { type: "image", attrs: { src: "https://evil.test/a.png", alt: "a", credit: "b" } },
      ],
    }
    expect(runChecks(doc, meta()).blocking.map((f) => f.id)).toContain("image-host")
  })

  it("blocks empty headings and level skips", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "A" }] },
        { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "B" }] },
        { type: "heading", attrs: { level: 2 }, content: [] },
      ],
    }
    const report = runChecks(doc, meta())
    expect(report.blocking.map((f) => f.id)).toContain("heading-empty")
  })

  it("blocks an all-caps article", () => {
    const doc = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "THIS IS ALL SHOUTING AND IT SHOULD BE BLOCKED BECAUSE IT IS UNPLEASANT TO READ FOR ANYONE".repeat(3) }] }],
    }
    expect(runChecks(doc, meta()).blocking.map((f) => f.id)).toContain("all-caps")
  })

  it("blocks news without an https source", () => {
    const report = runChecks(longBody, meta({ category: "News", sources: [] }))
    expect(report.blocking.map((f) => f.id)).toContain("news-source")
  })

  it("blocks more than two external links without a sources list", () => {
    const link = { type: "text", text: "x", marks: [{ type: "link", attrs: { href: "https://other.test/a" } }] }
    const doc = { type: "doc", content: [{ type: "paragraph", content: [link, link, link] }] }
    expect(runChecks(doc, meta({ sources: [] })).blocking.map((f) => f.id)).toContain("external-links")
  })

  it("blocks citation markers that do not match the list", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Claim" }, { type: "citation", attrs: { index: 1 } }] },
      ],
    }
    expect(runChecks(doc, meta()).blocking.map((f) => f.id)).toContain("citations-mismatch")
  })

  it("warns but never blocks an admin", () => {
    const report = runChecks(longBody, meta({ title: "Short", role: "admin" }))
    expect(report.blocking.length).toBeGreaterThan(0)
    expect(report.canSubmit).toBe(true)
  })

  it("computes a Flesch score in a sane range", () => {
    expect(fleschReadingEase("The cat sat on the mat. It was warm.")).toBeGreaterThan(80)
    expect(
      fleschReadingEase(
        "Notwithstanding the aforementioned considerations, the institutional framework necessitates comprehensive re-evaluation.",
      ),
    ).toBeLessThan(30)
  })

  it("warns about duplicate headings", () => {
    const doc = {
      type: "doc",
      content: [
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Same" }] },
        { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Same" }] },
      ],
    }
    expect(runChecks(doc, meta()).warnings.map((f) => f.id)).toContain("heading-duplicate")
  })
})
