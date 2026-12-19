import { describe, expect, it } from "vitest"
import { EMBEDDING_DIMENSIONS, cosineSimilarity, embedText, toVectorLiteral } from "./embeddings"

describe("embedText", () => {
  it("always returns a vector of the column's width", () => {
    expect(embedText("Sakamoto Days season 2 trailer")).toHaveLength(EMBEDDING_DIMENSIONS)
    expect(embedText("")).toHaveLength(EMBEDDING_DIMENSIONS)
  })

  it("normalises to unit length so cosine is a fair comparison", () => {
    const vector = embedText("Sakamoto Days season 2 trailer reveals the ending song")
    const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))
    expect(norm).toBeCloseTo(1, 6)
  })

  it("scores shared wording above unrelated wording", () => {
    const article = embedText("Sakamoto Days season 2 trailer reveals the ending song")
    const sibling = embedText("Sakamoto Days season 2 cast adds new voices to the trailer")
    const unrelated = embedText("Crunchyroll adds a cooking show about bread")
    expect(cosineSimilarity(article, sibling)).toBeGreaterThan(cosineSimilarity(article, unrelated))
  })

  it("is deterministic", () => {
    expect(embedText("Attack on Titan final season")).toEqual(embedText("Attack on Titan final season"))
  })

  it("returns a zero vector for text with no usable tokens", () => {
    expect(embedText("a i o").every((value) => value === 0)).toBe(true)
  })

  it("serialises into the literal pgvector expects", () => {
    expect(toVectorLiteral([0, 0.5, -1])).toBe("[0,0.5,-1]")
  })
})
