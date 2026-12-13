/**
 * The block registry: one list of everything a writer can insert, shared by the
 * slash menu, the toolbar and (later) the Stage 3 blocks.
 *
 * It is deliberately data, not JSX: the editor maps `action` to a ProseMirror
 * command, so this file stays pure and unit-testable, and Stage 3 can add a
 * block by adding a row here plus a node in the schema. Nothing in the UI needs
 * to change.
 *
 * `available: false` entries are shown greyed out with "coming soon" rather than
 * hidden, so a writer can see where the roadmap is going without being able to
 * insert something the renderer cannot display.
 */

export type BlockGroup = "text" | "list" | "media" | "advanced"

export type BlockAction =
  | { type: "heading"; level: 2 | 3 }
  | { type: "bulletList" }
  | { type: "orderedList" }
  | { type: "blockquote" }
  | { type: "codeBlock" }
  | { type: "divider" }
  | { type: "callout"; kind: "info" | "warning" | "tip" }
  | { type: "spoiler"; label: string }
  | { type: "table" }
  | { type: "image" }
  | { type: "embed" }
  | { type: "citation" }
  | { type: "entityMention" }
  | { type: "infobox" }
  | { type: "timeline" }
  | { type: "comparison" }
  | { type: "imageCompare" }
  | { type: "sortableTable" }
  | { type: "ruby" }
  | { type: "paragraph" }

export type BlockDefinition = {
  id: string
  label: string
  description: string
  /** Extra search terms; the label is searched too. */
  keywords: string[]
  group: BlockGroup
  /** Icon name, resolved by the component. Keeps this module free of React. */
  icon: string
  /** Which stage ships it. 3 = planned. */
  stage: 1 | 2 | 3
  available: boolean
  action: BlockAction
}

export const BLOCKS: BlockDefinition[] = [
  {
    id: "paragraph",
    label: "Paragraph",
    description: "Plain body text",
    keywords: ["text", "body", "p"],
    group: "text",
    icon: "pilcrow",
    stage: 1,
    available: true,
    action: { type: "paragraph" },
  },
  {
    id: "heading-2",
    label: "Heading",
    description: "A section title",
    keywords: ["h2", "section", "subhead", "heading"],
    group: "text",
    icon: "heading",
    stage: 1,
    available: true,
    action: { type: "heading", level: 2 },
  },
  {
    id: "heading-3",
    label: "Subheading",
    description: "A title inside a section",
    keywords: ["h3", "subhead", "heading"],
    group: "text",
    icon: "heading",
    stage: 1,
    available: true,
    action: { type: "heading", level: 3 },
  },
  {
    id: "bullet-list",
    label: "Bulleted list",
    description: "A list without numbers",
    keywords: ["ul", "bullet", "list", "points"],
    group: "list",
    icon: "list",
    stage: 1,
    available: true,
    action: { type: "bulletList" },
  },
  {
    id: "ordered-list",
    label: "Numbered list",
    description: "A numbered list",
    keywords: ["ol", "number", "list", "steps", "ranked"],
    group: "list",
    icon: "listOrdered",
    stage: 1,
    available: true,
    action: { type: "orderedList" },
  },
  {
    id: "quote",
    label: "Quote",
    description: "A quotation from someone",
    keywords: ["blockquote", "cite", "say"],
    group: "text",
    icon: "quote",
    stage: 1,
    available: true,
    action: { type: "blockquote" },
  },
  {
    id: "callout-info",
    label: "Callout",
    description: "A highlighted note",
    keywords: ["info", "note", "callout", "box"],
    group: "text",
    icon: "info",
    stage: 1,
    available: true,
    action: { type: "callout", kind: "info" },
  },
  {
    id: "callout-warning",
    label: "Warning callout",
    description: "A caution the reader should not miss",
    keywords: ["warn", "caution", "alert", "callout"],
    group: "text",
    icon: "alert",
    stage: 1,
    available: true,
    action: { type: "callout", kind: "warning" },
  },
  {
    id: "callout-tip",
    label: "Tip callout",
    description: "A helpful aside",
    keywords: ["tip", "hint", "advice", "callout"],
    group: "text",
    icon: "bulb",
    stage: 1,
    available: true,
    action: { type: "callout", kind: "tip" },
  },
  {
    id: "spoiler",
    label: "Spoiler",
    description: "Text the reader taps to reveal",
    keywords: ["spoiler", "hidden", "reveal", "spoilers"],
    group: "text",
    icon: "eyeOff",
    stage: 1,
    available: true,
    action: { type: "spoiler", label: "Spoiler" },
  },
  {
    id: "image",
    label: "Image",
    description: "Upload a picture from your device",
    keywords: ["photo", "picture", "img", "upload", "screenshot"],
    group: "media",
    icon: "image",
    stage: 1,
    available: true,
    action: { type: "image" },
  },
  {
    id: "table",
    label: "Table",
    description: "Rows and columns",
    keywords: ["grid", "columns", "rows", "table"],
    group: "advanced",
    icon: "table",
    stage: 1,
    available: true,
    action: { type: "table" },
  },
  {
    id: "embed",
    label: "Embed",
    description: "A YouTube video or an X post",
    keywords: ["youtube", "video", "tweet", "x", "embed", "twitter"],
    group: "media",
    icon: "video",
    stage: 1,
    available: true,
    action: { type: "embed" },
  },
  {
    id: "citation",
    label: "Citation",
    description: "A numbered source at the end",
    keywords: ["source", "reference", "footnote", "cite", "citation"],
    group: "advanced",
    icon: "book",
    stage: 1,
    available: true,
    action: { type: "citation" },
  },
  {
    id: "divider",
    label: "Divider",
    description: "A horizontal line between sections",
    keywords: ["hr", "line", "separator", "divider"],
    group: "text",
    icon: "minus",
    stage: 1,
    available: true,
    action: { type: "divider" },
  },
  {
    id: "code-block",
    label: "Code block",
    description: "Monospaced, preserves spacing",
    keywords: ["code", "pre", "snippet", "code block"],
    group: "advanced",
    icon: "code",
    stage: 1,
    available: true,
    action: { type: "codeBlock" },
  },

  // --- Stage 3: registered now so the menu has a place for them -------------
  {
    id: "infobox",
    label: "Infobox",
    description: "Key facts in a box",
    keywords: ["infobox", "facts", "stats", "card"],
    group: "advanced",
    icon: "info",
    stage: 3,
    available: true,
    action: { type: "infobox" },
  },
  {
    id: "timeline",
    label: "Timeline",
    description: "A sequence of events",
    keywords: ["timeline", "history", "events", "chronology"],
    group: "advanced",
    icon: "clock",
    stage: 3,
    available: true,
    action: { type: "timeline" },
  },
  {
    id: "comparison",
    label: "Comparison",
    description: "Compare titles side by side",
    keywords: ["compare", "versus", "vs", "table"],
    group: "advanced",
    icon: "columns",
    stage: 3,
    available: true,
    action: { type: "comparison" },
  },
  {
    id: "image-compare",
    label: "Before/after slider",
    description: "Two pictures with a divider the reader drags",
    keywords: ["compare", "slider", "before", "after", "blu-ray", "dvd", "remaster"],
    group: "media",
    icon: "sliders",
    stage: 3,
    available: true,
    action: { type: "imageCompare" },
  },
  {
    id: "table-sortable",
    label: "Sortable table",
    description: "A table the reader can sort by any column",
    keywords: ["sort", "sortable", "table", "filter", "rank", "ratings"],
    group: "advanced",
    icon: "table",
    stage: 3,
    available: true,
    action: { type: "sortableTable" },
  },
  {
    id: "ruby",
    label: "Reading (ruby)",
    description: "Small characters above the text, for Japanese readings",
    keywords: ["ruby", "furigana", "reading", "japanese", "kana", "pronunciation"],
    group: "text",
    icon: "languages",
    stage: 3,
    available: true,
    action: { type: "ruby" },
  },
  {
    id: "entity-mention",
    label: "Mention an entity",
    description: "Link an anime, studio or person",
    keywords: ["entity", "mention", "anime", "studio", "person", "link", "at"],
    group: "advanced",
    icon: "at",
    stage: 3,
    available: true,
    action: { type: "entityMention" },
  },
]

export const AVAILABLE_BLOCKS = BLOCKS.filter((block) => block.available)

/**
 * Fuzzy match, scored so the best result is first.
 *
 * Scoring: an exact prefix on the label beats a word-prefix, which beats a
 * substring, which beats a subsequence (all query characters in order). Empty
 * query returns everything, in registry order, so "/" alone is a menu.
 */
export function scoreBlock(block: BlockDefinition, query: string): number | null {
  const q = query.trim().toLowerCase()
  if (!q) return 0
  const label = block.label.toLowerCase()
  const haystacks = [label, ...block.keywords.map((keyword) => keyword.toLowerCase())]

  if (label.startsWith(q)) return 100 - label.length
  if (label.split(/\s+/).some((word) => word.startsWith(q))) return 80 - label.length
  if (haystacks.some((text) => text.startsWith(q))) return 70
  if (haystacks.some((text) => text.includes(q))) return 50
  if (haystacks.some((text) => isSubsequence(q, text))) return 20
  return null
}

function isSubsequence(needle: string, haystack: string): boolean {
  let index = 0
  for (const char of haystack) {
    if (char === needle[index]) index += 1
    if (index === needle.length) return true
  }
  return index === needle.length
}

/** Blocks matching a query, best first. Unavailable blocks sort last. */
export function filterBlocks(query: string, blocks: BlockDefinition[] = BLOCKS): BlockDefinition[] {
  // An empty query is the plain menu: registry order, not alphabetical.
  if (!query.trim()) return blocks.slice()
  const scored: { block: BlockDefinition; score: number }[] = []
  for (const block of blocks) {
    const score = scoreBlock(block, query)
    if (score === null) continue
    scored.push({ block, score: score - (block.available ? 0 : 1000) })
  }
  return scored
    .sort((a, b) => b.score - a.score || a.block.label.localeCompare(b.block.label))
    .map((entry) => entry.block)
}
