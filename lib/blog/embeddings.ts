/**
 * Article embeddings, computed locally.
 *
 * This is a hashed term-frequency vector: every token is hashed into one of
 * EMBEDDING_DIMENSIONS buckets with a stable sign, weighted by 1 + log(count),
 * and the result is L2-normalised so cosine distance works. It needs no model
 * download, no API key and no per-call cost, which is why it is the default.
 *
 * It is lexical, not neural: it matches shared wording and shared names, not
 * meaning. Swapping in a neural provider later means replacing `embedText` with
 * one that returns the same 384 numbers; nothing else changes, because the
 * column, the index and the query are already in place.
 */

export const EMBEDDING_DIMENSIONS = 384
/** Very short tokens ("a", "of") carry no signal and add noise. */
const MIN_TOKEN_LENGTH = 2

function fnv1a(value: string): number {
  let hash = 0x811c9dc5
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193) >>> 0
  }
  return hash >>> 0
}

export function tokenize(text: string): string[] {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= MIN_TOKEN_LENGTH)
}

export function embedText(text: string): number[] {
  const vector = new Array<number>(EMBEDDING_DIMENSIONS).fill(0)
  const counts = new Map<string, number>()
  for (const token of tokenize(text)) counts.set(token, (counts.get(token) ?? 0) + 1)

  for (const [token, count] of counts) {
    const hash = fnv1a(token)
    const bucket = hash % EMBEDDING_DIMENSIONS
    // A second bit of the same hash decides the sign, so unrelated tokens that
    // collide cancel out instead of piling up.
    const sign = (hash >>> 16) & 1 ? -1 : 1
    vector[bucket] += sign * (1 + Math.log(count))
  }

  const norm = Math.sqrt(vector.reduce((sum, value) => sum + value * value, 0))
  if (norm === 0) return vector
  return vector.map((value) => value / norm)
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) return 0
  let dot = 0
  let normA = 0
  let normB = 0
  for (let index = 0; index < a.length; index += 1) {
    dot += a[index] * b[index]
    normA += a[index] * a[index]
    normB += b[index] * b[index]
  }
  if (normA === 0 || normB === 0) return 0
  return dot / (Math.sqrt(normA) * Math.sqrt(normB))
}

/** The literal pgvector accepts for a `vector` column. */
export function toVectorLiteral(vector: number[]): string {
  return `[${vector.map((value) => Number(value.toFixed(6))).join(",")}]`
}
