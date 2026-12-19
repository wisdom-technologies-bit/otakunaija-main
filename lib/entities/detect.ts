import { buildAhoCorasick } from "./aho-corasick"
import type { EntityMentionInput } from "./types"

/**
 * Finds which entities an article mentions, for `entity_mentions`.
 *
 * This is the write side of the linker in `autolink.ts`: same matcher, same
 * word-boundary rule, but here every occurrence counts and the position of the
 * first one is stored, because the entity page orders articles by where the
 * subject first appears.
 *
 * It is deliberately cheap: one pass over the text for the whole dictionary.
 */

export type DetectableEntity = { id: number; terms: string[] }

/** Shorter than this is a word, not a name: "It", "Air", "K". */
const MIN_TERM_LENGTH = 4
const BOUNDARY = /[\p{L}\p{N}]/u

export function detectMentions(text: string, entities: DetectableEntity[]): EntityMentionInput[] {
  if (!text || entities.length === 0) return []

  const terms: { entity: number; term: string }[] = []
  for (let index = 0; index < entities.length; index += 1) {
    for (const raw of entities[index].terms) {
      const term = raw.trim()
      if (term.length >= MIN_TERM_LENGTH) terms.push({ entity: index, term })
    }
  }
  if (terms.length === 0) return []

  const finder = buildAhoCorasick(terms.map((entry) => entry.term))
  const hits = finder
    .find(text)
    .filter((hit) => {
      const before = text[hit.start - 1] ?? ""
      const after = text[hit.end] ?? ""
      if (before && BOUNDARY.test(before)) return false
      if (after && BOUNDARY.test(after)) return false
      return true
    })
    // Longest match wins at the same position, so "Sakamoto Days" is not also
    // counted as a mention of a character called Sakamoto.
    .sort((a, b) => a.start - b.start || b.end - a.end)

  const perEntity = new Map<number, { count: number; first: number }>()
  let cursor = -1
  for (const hit of hits) {
    if (hit.start < cursor) continue
    cursor = hit.end
    const entityId = entities[terms[hit.pattern].entity].id
    const seen = perEntity.get(entityId)
    if (seen) seen.count += 1
    else perEntity.set(entityId, { count: 1, first: hit.start })
  }

  return [...perEntity.entries()]
    .map(([entityId, value]) => ({ entityId, count: value.count, firstPosition: value.first }))
    .sort((a, b) => a.firstPosition - b.firstPosition)
}
