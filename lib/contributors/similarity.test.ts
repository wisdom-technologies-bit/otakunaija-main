import { describe, expect, it } from "vitest"
import {
  detectPatterns,
  estimateJaccard,
  findDuplicates,
  jaccard,
  minhashSignature,
  shingles,
  sourceCopyScore,
  titleSimilarity,
} from "./similarity"

const ARTICLE =
  "The second season of the anime was announced on Friday by the studio, with a " +
  "teaser that confirms the main cast is returning. The broadcast is scheduled for " +
  "next spring, and the studio said the staff list is largely unchanged. Fans had " +
  "been waiting since the first season ended with an open ending that never " +
  "resolved the central mystery of the story."

describe("titleSimilarity", () => {
  it("flags a near-identical title and ignores an unrelated one", () => {
    const a = "Jujutsu Kaisen season 3 announced for spring"
    const b = "Jujutsu Kaisen Season 3 Announced For Spring!"
    const c = "One Piece film review: a good time at sea"
    expect(titleSimilarity(a, b)).toBeGreaterThan(0.7)
    expect(titleSimilarity(a, c)).toBeLessThan(0.3)
  })
})

describe("minhash", () => {
  it("estimates Jaccard within a reasonable error", () => {
    const a = shingles(ARTICLE)
    const b = shingles(`${ARTICLE} An extra sentence about the director.`)
    const exact = jaccard(a, b)
    const estimate = estimateJaccard(minhashSignature(a), minhashSignature(b))
    expect(Math.abs(exact - estimate)).toBeLessThan(0.12)
  })

  it("gives identical documents a similarity of 1", () => {
    const a = shingles(ARTICLE)
    expect(estimateJaccard(minhashSignature(a), minhashSignature(a))).toBe(1)
  })
})

describe("findDuplicates", () => {
  it("finds a body that was already published", () => {
    const result = findDuplicates(
      { title: "Season 3 announced", body: ARTICLE },
      [{ kind: "post", id: 5, title: "Season 3 announced", body: ARTICLE }],
    )
    expect(result.titleMatches[0]).toMatchObject({ id: 5, kind: "post" })
    expect(result.bodyMatches[0]).toMatchObject({ id: 5, kind: "post" })
  })

  it("does not flag unrelated content", () => {
    const result = findDuplicates(
      { title: "A completely different headline", body: ARTICLE },
      [
        {
          kind: "submission",
          id: 9,
          title: "Bleach filler episodes ranked",
          body: "Filler episodes are a strange tradition. Some are good, most are not, and the ranking depends on what you want from the show.",
        },
      ],
    )
    expect(result.titleMatches).toHaveLength(0)
    expect(result.bodyMatches).toHaveLength(0)
  })

  it("skips candidates whose length makes a match impossible", () => {
    const longBody = ARTICLE.repeat(20)
    const result = findDuplicates({ title: "x", body: ARTICLE }, [{ kind: "post", id: 1, title: "y", body: longBody }])
    expect(result.bodyMatches).toHaveLength(0)
  })
})

describe("sourceCopyScore", () => {
  it("scores a pasted source near 1 and an original piece near 0", () => {
    expect(sourceCopyScore(ARTICLE, ARTICLE)).toBe(1)
    const original = "A short original review about a film I watched on a rainy afternoon in Lagos, with notes on pacing."
    expect(sourceCopyScore(original, ARTICLE)).toBeLessThan(0.2)
  })
})

describe("detectPatterns", () => {
  it("flags all caps, link-only and repeated paragraphs", () => {
    const flags = detectPatterns("THIS IS ALL CAPS AND IT KEEPS GOING FOR A WHILE SO THE RATIO IS CLEAR", [])
    expect(flags.map((flag) => flag.code)).toContain("all_caps")

    const linkOnly = detectPatterns("Watch here https://example.com/a and https://example.com/b", [
      { href: "https://example.com/a", isImage: false },
      { href: "https://example.com/b", isImage: false },
    ])
    expect(linkOnly.map((flag) => flag.code)).toContain("link_only")

    const block =
      "This is a repeated paragraph with enough words to be counted as a block of text that repeats exactly, " +
      "which is the sort of thing a bulk content farm does when it pads an article to reach a word count."
    const repeated = detectPatterns(`${block}\n\n${block}`, [])
    expect(repeated.map((flag) => flag.code)).toContain("repeated_paragraphs")
  })

  it("stays quiet on a normal article", () => {
    const flags = detectPatterns(ARTICLE, [])
    expect(flags).toHaveLength(0)
  })
})
