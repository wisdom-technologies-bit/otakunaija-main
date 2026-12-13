import { describe, expect, it } from "vitest"
import {
  anchorFromSelection,
  findQuote,
  normaliseQuote,
  plainComment,
  resolveAnchor,
} from "@/lib/studio/comment-anchor"

/**
 * Part 1.2: an inline comment follows its words.
 *
 * The anchor stores the quote; offsets go stale as soon as anyone types above
 * it. These tests pin the behaviour that matters: a quote is re-found after the
 * text moves, a re-wrapped quote still matches, and a deleted quote is reported
 * as detached rather than silently dropped or silently moved.
 */

const document = "The first season aired in 2018.\n\nThe second season arrived two years later, with a new studio."

describe("comment anchors", () => {
  it("finds a quote that has moved down the document", () => {
    const found = findQuote(document, "with a new studio")
    expect(found).not.toBeNull()
    expect(document.slice(found!.from, found!.to)).toBe("with a new studio")
  })

  it("matches across a line break and repeated whitespace", () => {
    const found = findQuote(document, "2018.   The second season")
    expect(found).not.toBeNull()
    expect(found!.to).toBeGreaterThan(found!.from)
  })

  it("is case insensitive as a fallback", () => {
    const found = findQuote(document, "THE FIRST SEASON")
    expect(found).not.toBeNull()
    expect(document.slice(found!.from, found!.to).toLowerCase()).toBe("the first season")
  })

  it("reports a deleted quote as detached", () => {
    const state = resolveAnchor(document, { quote: "a sentence nobody wrote" })
    expect(state.state).toBe("detached")
  })

  it("reports a present quote as attached with offsets", () => {
    const state = resolveAnchor(document, { quote: "The second season arrived" })
    expect(state.state).toBe("attached")
  })

  it("refuses an empty selection", () => {
    expect(anchorFromSelection({ quote: "   " })).toBeNull()
  })

  it("caps the stored quote", () => {
    const anchor = anchorFromSelection({ quote: "x".repeat(900) })
    expect(anchor!.quote.length).toBe(400)
  })

  it("collapses whitespace in a stored quote", () => {
    expect(normaliseQuote("  a\n\n  b  ")).toBe("a b")
  })

  it("stores comments as plain text, never markup", () => {
    expect(plainComment("<script>alert(1)</script>Looks wrong")).toBe("alert(1)Looks wrong")
    expect(plainComment("a".repeat(2000)).length).toBe(1000)
  })
})
