import { describe, expect, it } from "vitest"
import { BLOCKS, AVAILABLE_BLOCKS, filterBlocks, scoreBlock } from "@/lib/studio/blocks"

/** Prompt 52, 2.1: the block registry and its fuzzy filter. */

describe("block registry", () => {
  it("has unique ids and at least one keyword each", () => {
    const ids = BLOCKS.map((block) => block.id)
    expect(new Set(ids).size).toBe(ids.length)
    for (const block of BLOCKS) {
      expect(block.keywords.length, block.id).toBeGreaterThan(0)
      expect(block.label.length, block.id).toBeGreaterThan(0)
    }
  })

  it("covers everything the slash menu promises", () => {
    const ids = AVAILABLE_BLOCKS.map((block) => block.id)
    for (const required of [
      "heading-2",
      "heading-3",
      "bullet-list",
      "ordered-list",
      "quote",
      "callout-info",
      "callout-warning",
      "callout-tip",
      "spoiler",
      "image",
      "table",
      "embed",
      "citation",
      "divider",
      "code-block",
    ]) {
      expect(ids, required).toContain(required)
    }
  })

  it("offers a block only once the schema and the renderer can carry it", () => {
    // Every Stage 3 block is now available, and each names the action the
    // editor's runBlock switch handles. A block whose action has no case would
    // insert nothing and look broken, so the mapping is asserted here.
    const expected: Record<string, string> = {
      "entity-mention": "entityMention",
      infobox: "infobox",
      timeline: "timeline",
      comparison: "comparison",
    }
    for (const [id, action] of Object.entries(expected)) {
      const block = BLOCKS.find((item) => item.id === id)
      expect(block, id).toBeTruthy()
      expect(block?.available, id).toBe(true)
      expect(block?.stage, id).toBe(3)
      expect(block?.action.type, id).toBe(action)
    }
  })

  it("has no block that claims to be available while describing itself as coming soon", () => {
    for (const block of BLOCKS.filter((item) => item.available)) {
      expect(block.description.toLowerCase(), block.id).not.toContain("coming soon")
    }
  })

  it("has no h1 block, because the article title is the h1", () => {
    const headingLevels = BLOCKS.flatMap((block) => (block.action.type === "heading" ? [block.action.level] : []))
    expect(headingLevels).toEqual([2, 3])
  })
})

describe("fuzzy filter", () => {
  it("returns everything for an empty query, in registry order", () => {
    expect(filterBlocks("").map((block) => block.id)).toEqual(BLOCKS.map((block) => block.id))
  })

  it("finds a block by its shortcut", () => {
    expect(filterBlocks("h2")[0]?.id).toBe("heading-2")
    expect(filterBlocks("h3")[0]?.id).toBe("heading-3")
    expect(filterBlocks("ul")[0]?.id).toBe("bullet-list")
    expect(filterBlocks("ol")[0]?.id).toBe("ordered-list")
  })

  it("finds a block by a keyword", () => {
    expect(filterBlocks("img")[0]?.id).toBe("image")
    expect(filterBlocks("tweet")[0]?.id).toBe("embed")
    expect(filterBlocks("footnote")[0]?.id).toBe("citation")
    expect(filterBlocks("warn")[0]?.id).toBe("callout-warning")
  })

  it("matches a subsequence, so typos with missing letters still find the block", () => {
    expect(filterBlocks("cllout").map((block) => block.id)).toContain("callout-info")
    expect(filterBlocks("tb").map((block) => block.id)).toContain("table")
  })

  it("returns nothing for nonsense", () => {
    expect(filterBlocks("zzzzzz")).toEqual([])
  })

  it("puts an available block ahead of an unavailable one for the same query", () => {
    const results = filterBlocks("table")
    expect(results[0]?.available).toBe(true)
  })

  it("scores a label prefix above a keyword hit", () => {
    const quote = BLOCKS.find((block) => block.id === "quote")!
    const embed = BLOCKS.find((block) => block.id === "embed")!
    expect(scoreBlock(quote, "quo")).toBeGreaterThan(scoreBlock(embed, "quo") ?? 0)
  })
})
