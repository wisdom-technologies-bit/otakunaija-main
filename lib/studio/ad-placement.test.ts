import { describe, expect, it } from "vitest"
import { EVERY_WORDS, FIRST_WORDS, MAX_ADS, MIN_WORDS, planInArticleAds, splitAtBoundaries } from "./ad-placement"

type N = { type: string; text?: string; content?: N[] }

const para = (words: number): N => ({
  type: "paragraph",
  content: [{ type: "text", text: Array.from({ length: words }, (_, i) => `w${i}`).join(" ") }],
})
const heading = (): N => ({ type: "heading", content: [{ type: "text", text: "A heading" }] })
const image = (): N => ({ type: "image" })
const doc = (...content: N[]) => ({ type: "doc", content })

describe("planInArticleAds", () => {
  it("puts nothing in a short article", () => {
    expect(planInArticleAds(doc(para(100), para(100), para(100)))).toEqual([])
    expect(planInArticleAds(doc(para(MIN_WORDS - 1)))).toEqual([])
  })

  it("puts nothing in an empty or missing document", () => {
    expect(planInArticleAds(null)).toEqual([])
    expect(planInArticleAds(doc())).toEqual([])
  })

  it("never lands inside the first words", () => {
    const plan = planInArticleAds(doc(para(50), para(50), para(50), para(400), para(400)))
    expect(plan.length).toBeGreaterThan(0)
    // boundary 1 would be after 50 words, boundary 2 after 100: both inside
    // the lede. The first allowed boundary is after FIRST_WORDS words.
    expect(plan[0]).toBeGreaterThanOrEqual(3)
    expect(FIRST_WORDS).toBe(200)
  })

  it("spaces the slots roughly one per EVERY_WORDS", () => {
    const blocks = Array.from({ length: 12 }, () => para(200))
    const plan = planInArticleAds(doc(...blocks))
    expect(plan.length).toBe(3)
    expect(EVERY_WORDS).toBe(350)
  })

  it("never puts an ad directly under a heading", () => {
    const plan = planInArticleAds(
      doc(para(250), heading(), para(300), heading(), para(300), para(300), para(300)),
    )
    for (const boundary of plan) {
      const block = doc(
        para(250), heading(), para(300), heading(), para(300), para(300), para(300),
      ).content[boundary]
      expect(block?.type).not.toBe("heading")
    }
  })

  it("never puts an ad beside an image or another visual break", () => {
    const blocks = [para(250), image(), para(250), para(250), para(250), para(250)]
    const plan = planInArticleAds(doc(...blocks))
    for (const boundary of plan) {
      expect(blocks[boundary - 1]?.type).not.toBe("image")
      expect(blocks[boundary]?.type).not.toBe("image")
    }
  })

  it("caps the number of slots", () => {
    const blocks = Array.from({ length: 40 }, () => para(300))
    expect(planInArticleAds(doc(...blocks)).length).toBeLessThanOrEqual(MAX_ADS)
  })

  it("returns boundaries in ascending order with no duplicates", () => {
    const blocks = Array.from({ length: 20 }, () => para(180))
    const plan = planInArticleAds(doc(...blocks))
    expect([...new Set(plan)]).toEqual(plan)
    expect([...plan].sort((a, b) => a - b)).toEqual(plan)
  })
})

describe("splitAtBoundaries", () => {
  const blocks = [para(1), para(1), para(1), para(1), para(1)]

  it("returns the whole document when there are no boundaries", () => {
    expect(splitAtBoundaries(blocks, [])).toEqual([blocks])
  })

  it("splits at each boundary and keeps every block exactly once", () => {
    const segments = splitAtBoundaries(blocks, [2, 4])
    expect(segments.map((segment) => segment.length)).toEqual([2, 2, 1])
    expect(segments.flat()).toEqual(blocks)
  })

  it("ignores a boundary at 0 or past the end", () => {
    expect(splitAtBoundaries(blocks, [0, 9])).toEqual([blocks])
  })
})
