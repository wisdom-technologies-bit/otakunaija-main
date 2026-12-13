import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { HANDBOOK_SEED, toDoc, parseInline } from "@/lib/contributors/handbook-seed"

/**
 * The handbook must not drift from the editor.
 *
 * Until prompt 54 this test read the JSX page. The handbook is now
 * `handbook_pages` rows seeded from `lib/contributors/handbook-seed.ts`, so the
 * test reads the SEED: that is what a fresh install and a re-seed produce, and
 * it is the text every writer starts from. An editor can add a section on top of
 * it; nothing can remove a block from the palette without this failing.
 */
const seedText = HANDBOOK_SEED.map((page) => {
  const body = page.blocks
    .map((block) => (block.kind === "list" ? block.items.join("\n") : block.text))
    .join("\n")
  return `${page.title}\n${body}`
}).join("\n\n")

describe("writers' handbook", () => {
  it("mentions every block that is actually available", async () => {
    const { BLOCKS } = await import("@/lib/studio/blocks")
    const available = BLOCKS.filter((block) => block.available)
    const missing = available.filter((block) => {
      const label = block.label.toLowerCase()
      return !seedText.toLowerCase().includes(label)
    })
    expect(missing.map((block) => block.label)).toEqual([])
  })

  it("documents the mention triggers the editor listens for", () => {
    expect(seedText).toContain("@")
    expect(seedText).toContain("[[")
  })

  it("does not promise a feature the studio does not have", () => {
    const forbidden = ["coming soon", "will be available"]
    for (const phrase of forbidden) {
      expect(seedText.toLowerCase()).not.toContain(phrase)
    }
  })

  it("is reachable from the public contributor page and the dashboard help page", () => {
    expect(readFileSync("app/(site)/contributors/page.tsx", "utf8")).toContain("/contributors/handbook")
    expect(readFileSync("app/(studio)/contributor/(dashboard)/help/page.tsx", "utf8")).toContain("/contributors/handbook")
  })

  it("seeds twelve ordered pages with unique slugs", () => {
    expect(HANDBOOK_SEED).toHaveLength(12)
    const slugs = new Set(HANDBOOK_SEED.map((page) => page.slug))
    expect(slugs.size).toBe(12)
    for (const page of HANDBOOK_SEED) {
      expect(page.slug).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/)
      expect(page.title.length).toBeGreaterThan(2)
    }
    const orders = HANDBOOK_SEED.map((page) => page.sortOrder)
    expect([...orders].sort((a, b) => a - b)).toEqual(orders)
  })

  it("converts the seed into the article schema", () => {
    const doc = toDoc(HANDBOOK_SEED[0].blocks) as { type: string; content: { type: string }[] }
    expect(doc.type).toBe("doc")
    expect(doc.content.length).toBeGreaterThan(0)
    expect(doc.content.every((node) => typeof node.type === "string")).toBe(true)
  })

  it("parses the inline marks the seed uses and keeps unknown text literal", () => {
    expect(parseInline("**bold** and *italic* and `code`")).toEqual([
      { text: "bold", bold: true },
      { text: " and " },
      { text: "italic", italic: true },
      { text: " and " },
      { text: "code", code: true },
    ])
    expect(parseInline("a [link](https://example.com) here")).toEqual([
      { text: "a " },
      { text: "link", href: "https://example.com" },
      { text: " here" },
    ])
    expect(parseInline("50% off")).toEqual([{ text: "50% off" }])
  })
})
