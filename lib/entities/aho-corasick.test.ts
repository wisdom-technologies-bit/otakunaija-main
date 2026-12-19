import { describe, expect, it } from "vitest"
import { buildAhoCorasick } from "./aho-corasick"

/** The classic Aho-Corasick example: overlapping patterns found in one pass. */
const CLASSIC = ["he", "she", "his", "hers"]

function found(patterns: string[], text: string): string[] {
  const matcher = buildAhoCorasick(patterns)
  return matcher
    .find(text)
    .map((hit) => `${patterns[hit.pattern]}@${hit.start}-${hit.end}`)
    .sort()
}

describe("buildAhoCorasick", () => {
  it("finds every overlapping pattern in one pass", () => {
    expect(found(CLASSIC, "ushers")).toEqual(["he@2-4", "hers@2-6", "she@1-4"])
  })

  it("reports offsets that slice the original text", () => {
    const matcher = buildAhoCorasick(["Sakamoto Days"])
    const text = "The Sakamoto Days trailer is here"
    const [hit] = matcher.find(text)
    expect(text.slice(hit.start, hit.end)).toBe("Sakamoto Days")
  })

  it("matches regardless of case", () => {
    const matcher = buildAhoCorasick(["TMS Entertainment"])
    const text = "tms entertainment once again animates it"
    const [hit] = matcher.find(text)
    expect(text.slice(hit.start, hit.end)).toBe("tms entertainment")
  })

  it("returns nothing when no pattern occurs", () => {
    expect(buildAhoCorasick(["Gintama"]).find("Nothing about that here")).toEqual([])
  })

  it("returns nothing for empty input", () => {
    expect(buildAhoCorasick([]).find("Sakamoto Days")).toEqual([])
    expect(buildAhoCorasick(["Gintama"]).find("")).toEqual([])
  })

  it("finds a pattern that appears more than once", () => {
    const matcher = buildAhoCorasick(["Manga"])
    const hits = matcher.find("Manga, more manga")
    expect(hits.map((hit) => hit.start)).toEqual([0, 12])
  })

  it("handles accented names", () => {
    const matcher = buildAhoCorasick(["Yūichi Fukuda"])
    const text = "Yūichi Fukuda directed the film"
    const [hit] = matcher.find(text)
    expect(text.slice(hit.start, hit.end)).toBe("Yūichi Fukuda")
  })

  it("keeps a pattern that is a suffix of another", () => {
    expect(found(["Days", "Sakamoto Days"], "Sakamoto Days")).toEqual(["Days@9-13", "Sakamoto Days@0-13"])
  })
})
