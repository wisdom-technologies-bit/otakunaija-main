/**
 * Comment anchors: where an inline review comment sits in a document.
 *
 * An anchor stores the QUOTE the editor selected, plus the offsets and block
 * index it was taken from. Offsets go stale the moment the writer edits above
 * the quote, so the quote is what decides: after an edit the comment is re-found
 * by searching the current document for that text.
 *
 * If the text is gone the comment is not deleted and not silently moved. It is
 * "detached": the panel still shows the quote and says the text is no longer in
 * the article, which is the only honest thing to say about a comment on a
 * sentence someone removed.
 *
 * Everything here is pure and unit tested (tests/studio/comment-anchor.test.ts).
 */

export type CommentAnchor = {
  /** The selected text, exactly as the editor saw it. */
  quote: string
  /** Index of the top-level block the selection started in, when known. */
  blockIndex?: number
  /** Character offsets within the block, when known. */
  from?: number
  to?: number
}

export const QUOTE_MAX = 400
export const COMMENT_MAX = 1000

/** Collapses whitespace so a quote survives a re-wrap. */
export function normaliseQuote(value: string): string {
  return (value ?? "").replace(/\s+/g, " ").trim()
}

/**
 * Finds the quote in the document text.
 *
 * Tries the exact normalised form first, then a case-insensitive match, because
 * an editor capitalising a heading should not detach a comment about it. Returns
 * character offsets in the ORIGINAL string so the caller can highlight them.
 */
export function findQuote(documentText: string, quote: string): { from: number; to: number } | null {
  const needle = normaliseQuote(quote)
  if (!needle) return null

  const haystack = documentText ?? ""
  const direct = haystack.indexOf(needle)
  if (direct >= 0) return { from: direct, to: direct + needle.length }

  // Whitespace-insensitive scan: build an index map from the collapsed text back
  // to the original offsets, so a quote that spans a line break still matches.
  const positions: number[] = []
  let collapsed = ""
  for (let index = 0; index < haystack.length; index += 1) {
    const char = haystack[index]
    if (/\s/.test(char)) {
      if (collapsed.endsWith(" ")) continue
      collapsed += " "
      positions.push(index)
      continue
    }
    collapsed += char.toLowerCase()
    positions.push(index)
  }

  const target = needle.toLowerCase()
  const at = collapsed.indexOf(target)
  if (at < 0) return null
  const start = positions[at]
  const end = positions[at + target.length - 1]
  if (start === undefined || end === undefined) return null
  return { from: start, to: end + 1 }
}

export type AnchorState =
  | { state: "attached"; from: number; to: number }
  | { state: "detached" }

/** Attached when the quote is still in the document, detached when it is not. */
export function resolveAnchor(documentText: string, anchor: CommentAnchor): AnchorState {
  const found = findQuote(documentText, anchor.quote)
  if (!found) return { state: "detached" }
  return { state: "attached", from: found.from, to: found.to }
}

/** Trims a selection to a sane quote and drops anything empty. */
export function anchorFromSelection(input: {
  quote: string
  blockIndex?: number
  from?: number
  to?: number
}): CommentAnchor | null {
  const quote = normaliseQuote(input.quote).slice(0, QUOTE_MAX)
  if (!quote) return null
  return {
    quote,
    ...(typeof input.blockIndex === "number" ? { blockIndex: input.blockIndex } : {}),
    ...(typeof input.from === "number" ? { from: input.from } : {}),
    ...(typeof input.to === "number" ? { to: input.to } : {}),
  }
}

/**
 * Plain text only, always.
 *
 * Comments are stored as text and rendered as text. This strips anything that
 * looks like markup so a `<script>` typed into a comment is shown, not executed,
 * and the stored row is the same string the reader will see.
 */
export function plainComment(value: string): string {
  return (value ?? "")
    .replace(/<[^>]*>/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, COMMENT_MAX)
}
