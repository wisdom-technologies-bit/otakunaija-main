/**
 * A "share this bit" link that opens the article scrolled to the exact words.
 *
 * Prompt 54 Part 2.7. Browsers support `#:~:text=`, but the naive form fails
 * when the phrase repeats ("Naruto" appears forty times). The spec allows
 * `text=start,end` and `text=prefix-,start,end,-suffix` for disambiguation, so
 * this builds the strongest form the selection allows:
 *
 *   1. `text=start,end` for a multi-word selection;
 *   2. plus the words immediately before and after as prefix/suffix, which is
 *      what makes a repeated phrase land on the right one.
 *
 * The selection is trimmed to a sane length: browsers cap the whole fragment
 * around 300 characters and silently ignore anything longer.
 */

const MAX_START = 120
const MAX_AFFIX = 40

function collapse(text: string): string {
  return text.replace(/\s+/g, " ").trim()
}

function clip(text: string, max: number): string {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const space = cut.lastIndexOf(" ")
  return space > 20 ? cut.slice(0, space) : cut
}

export type FragmentInput = {
  /** The selected text, already collapsed or not. */
  text: string
  /** Up to ~40 characters of text immediately before the selection. */
  prefix?: string
  /** Up to ~40 characters of text immediately after the selection. */
  suffix?: string
}

/**
 * Returns the fragment *without* the leading `#:~:`, or "" when the selection
 * is too short to be worth linking (a single character would match anything).
 */
export function buildTextFragment({ text, prefix, suffix }: FragmentInput): string {
  const start = clip(collapse(text), MAX_START)
  if (start.length < 3) return ""

  const head = prefix ? clip(collapse(prefix), MAX_AFFIX) : ""
  const tail = suffix ? clip(collapse(suffix), MAX_AFFIX) : ""

  // A multi-word selection can use start,end so the browser matches the whole
  // span, not just its first words. Single-word selections cannot.
  const words = start.split(" ").filter(Boolean)
  const end = words.length > 3 ? words.slice(-3).join(" ") : ""

  const core = end && end !== start ? `${encodeURIComponent(start)},${encodeURIComponent(end)}` : encodeURIComponent(start)
  if (!head && !tail) return `text=${core}`
  const pre = head ? `${encodeURIComponent(head)}-` : ""
  const post = tail ? `-${encodeURIComponent(tail)}` : ""
  return `text=${pre}${core}${post}`
}

/** The full href for a share link, including the article URL. */
export function buildShareHref(baseUrl: string, input: FragmentInput): string {
  const fragment = buildTextFragment(input)
  if (!fragment) return baseUrl
  return `${baseUrl}#:~:${fragment}`
}
