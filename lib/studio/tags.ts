/**
 * Tags, normalised once, on both sides.
 *
 * A tag is a short label a reader can follow. The rules are deliberately small:
 * trim, drop a leading "#", collapse internal whitespace, cap the length, and
 * de-duplicate case-insensitively while keeping the writer's capitalisation
 * ("One Piece" stays "One Piece", but "one piece" cannot be added again).
 *
 * Contributor drafts are capped at five tags; the cap is a product decision
 * (Prompt 52, 1.5) and the admin panel uses the same helper with its own cap.
 */

export const MAX_CONTRIBUTOR_TAGS = 5
export const MAX_TAG_LENGTH = 30

export function normaliseTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TAG_LENGTH)
}

/** Splits on commas, normalises, de-duplicates (case-insensitive), caps. */
export function normaliseTags(input: unknown, max = MAX_CONTRIBUTOR_TAGS): string[] {
  if (!Array.isArray(input)) return []
  const out: string[] = []
  const seen = new Set<string>()
  for (const item of input) {
    if (typeof item !== "string") continue
    for (const part of item.split(",")) {
      const tag = normaliseTag(part)
      if (!tag) continue
      const key = tag.toLowerCase()
      if (seen.has(key)) continue
      seen.add(key)
      out.push(tag)
      if (out.length >= max) return out
    }
  }
  return out
}

/** What is wrong with the writer's tag list, in one sentence, or null. */
export function tagProblem(tags: string[], max = MAX_CONTRIBUTOR_TAGS): string | null {
  if (tags.length === 0) return "Add at least one tag so readers can find this article."
  if (tags.length > max) return `Use at most ${max} tags.`
  const long = tags.find((tag) => tag.length > MAX_TAG_LENGTH)
  if (long) return `The tag "${long.slice(0, 20)}…" is longer than ${MAX_TAG_LENGTH} characters.`
  return null
}
