/**
 * Where the in-article ad slots go on a JSON article.
 *
 * Prompt 54 Part 2.4: the slots used to be a `(index + 1) % 4 === 0` guess on
 * markdown paragraphs, which put an ad in the middle of a list and directly
 * under a heading. This plans them from the document itself:
 *
 *   - nothing at all under MIN_WORDS words, because a short article with one
 *     ad in it is mostly ad;
 *   - never in the first FIRST_WORDS words, so the lede is unbroken;
 *   - then one roughly every EVERY_WORDS words;
 *   - never directly after a heading, and never next to a block that is itself
 *     a visual break (image, embed, infobox, timeline, table, comparison,
 *     spoiler, callout, list) — two interruptions in a row read as a wall;
 *   - at most MAX slots.
 *
 * Pure and dependency-free so it can be unit tested and so the reader page
 * decides placement on the server, before any HTML is sent.
 */

type Node = {
  type?: string
  attrs?: Record<string, unknown>
  content?: Node[]
  text?: string
}

/** Blocks that already interrupt the flow: never put an ad beside them. */
const BUSY_TYPES = new Set([
  "image",
  "imageCompare",
  "embed",
  "video",
  "infobox",
  "timeline",
  "table",
  "comparison",
  "spoiler",
  "callout",
  "bulletList",
  "orderedList",
  "blockquote",
  "horizontalRule",
  "footnotes",
  "ruby",
])

/** Headings are structural: an ad under one hides the section it introduces. */
const HEADING_TYPES = new Set(["heading"])

export const MIN_WORDS = 500
export const FIRST_WORDS = 200
export const EVERY_WORDS = 350
export const MAX_ADS = 3

function wordCount(node: Node): number {
  if (node.type === "text") {
    const text = (node.text ?? "").trim()
    return text.length === 0 ? 0 : text.split(/\s+/).length
  }
  return (node.content ?? []).reduce((total, child) => total + wordCount(child), 0)
}

/**
 * Top-level block indexes an ad may be inserted *before*.
 * 0 is always excluded: an ad above the first paragraph is a header slot.
 */
export function planInArticleAds(doc: Node | null | undefined): number[] {
  const blocks = doc?.content ?? []
  if (blocks.length === 0) return []

  const words = blocks.map(wordCount)
  const total = words.reduce((sum, count) => sum + count, 0)
  if (total < MIN_WORDS) return []

  const busy = blocks.map((block) => {
    const type = block.type ?? ""
    return BUSY_TYPES.has(type) || HEADING_TYPES.has(type)
  })

  const eligible = (index: number): boolean => {
    if (index <= 0 || index >= blocks.length) return false
    // The block before the boundary must not be busy, and the block after it
    // must not be a heading (an ad immediately under a heading).
    // Both sides of the boundary: an ad followed by an image is still two
    // interruptions in a row.
    if (busy[index - 1]) return false
    if (busy[index]) return false
    return true
  }

  const chosen: number[] = []
  let running = 0
  let nextAt = FIRST_WORDS

  for (let index = 0; index < blocks.length && chosen.length < MAX_ADS; index += 1) {
    running += words[index]
    if (running < nextAt) continue
    // Walk forward to the nearest boundary that is not a visual break, but
    // never past the end of the document.
    let candidate = index + 1
    while (candidate < blocks.length && !eligible(candidate)) candidate += 1
    if (candidate >= blocks.length) break
    if (!chosen.includes(candidate)) chosen.push(candidate)
    nextAt = running + EVERY_WORDS
  }

  return chosen.sort((a, b) => a - b)
}

/** Split a document into the segments the reader page renders between ads. */
export function splitAtBoundaries(blocks: Node[], boundaries: number[]): Node[][] {
  const segments: Node[][] = []
  let start = 0
  for (const boundary of boundaries) {
    if (boundary <= start || boundary >= blocks.length) continue
    segments.push(blocks.slice(start, boundary))
    start = boundary
  }
  segments.push(blocks.slice(start))
  return segments.filter((segment) => segment.length > 0)
}
