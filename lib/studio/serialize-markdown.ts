/**
 * JSON -> markdown, and markdown -> JSON.
 *
 * `posts.content` and `contributor_submissions.content_md` stay markdown so RSS,
 * the newsletter, search, the news automation and every old reader keep working
 * unchanged. They are DERIVED from the canonical ProseMirror JSON on every save
 * by `docToMarkdown`.
 *
 * Some studio nodes have no markdown equivalent. They serialise to the nearest
 * SAFE markdown, never raw HTML:
 *   callout      -> blockquote with a bold label
 *   spoilerBlock -> blockquote starting with "Spoiler:" + the label
 *   embed        -> a plain link to the provider
 *   citations    -> GFM-style footnote markers and a footnote definition list
 *   table        -> GFM pipe table
 * The reverse direction (markdown -> JSON) parses those back as blockquotes and
 * links. That is lossy on purpose: markdown is a projection of the document,
 * not a second source of truth.
 */

import MarkdownIt from "markdown-it"
import { MarkdownSerializer, defaultMarkdownSerializer } from "prosemirror-markdown"
import type { Node as PMNode } from "@tiptap/pm/model"
import { studioSchema, type StudioDoc } from "./schema"
import { convertTopicLinksInDoc, normaliseTopicHref, TOPIC_LINK_BASE } from "./topic-links"

/**
 * Extra information the projection can carry.
 *
 * `entities` is the resolved map for the mentions in THIS document (id -> type
 * and slug). With it, a mention projects as an absolute link to its topic page,
 * which is what RSS and the newsletter need; without it the label is written as
 * text, which is what search wants and what the stored `posts.content` keeps.
 */
export type MarkdownProjectionOptions = {
  entities?: Record<number, { type: string; slug: string; name?: string }>
}

/** markdown -> JSON options: which topic links can be turned back into mentions. */
export type MarkdownImportOptions = {
  topicLinks?: Map<string, { entityId: number; label: string }>
}

type State = Parameters<typeof defaultMarkdownSerializer.nodes.paragraph>[0]
type Ser = (state: State, node: PMNode, parent: PMNode, index: number) => void

const escapePipe = (value: string) => value.replace(/\|/g, "\\|")

function cellText(state: State, node: PMNode): string {
  let text = ""
  node.forEach((child) => {
    if (child.isText) text += child.text ?? ""
    else if (child.type.name === "hardBreak") text += " "
    else text += cellText(state, child)
  })
  return escapePipe(text.trim())
}

const nodes: Record<string, Ser> = {
  ...(defaultMarkdownSerializer.nodes as unknown as Record<string, Ser>),

  paragraph(state, node, parent, index) {
    state.renderInline(node)
    state.closeBlock(node)
    void parent
    void index
  },

  heading(state, node) {
    const level = Number(node.attrs.level ?? 2)
    state.write(`${state.repeat("#", Math.min(Math.max(level, 2), 3))} `)
    state.renderInline(node)
    state.closeBlock(node)
  },

  bulletList(state, node) {
    state.renderList(node, "  ", () => "- ")
  },

  orderedList(state, node) {
    state.renderList(node, "  ", (index) => `${index + 1}. `)
  },

  // Lists are rendered by renderList above, which already writes the bullet /
  // number prefix for each item; the item only renders its content.
  listItem(state, node) {
    state.renderContent(node)
  },

  blockquote(state, node) {
    state.wrapBlock("> ", null, node, () => state.renderContent(node))
  },

  codeBlock(state, node) {
    const language = String(node.attrs.language ?? "")
    state.write(`\`\`\`${language}\n`)
    state.text(node.textContent, false)
    state.ensureNewLine()
    state.write("```")
    state.closeBlock(node)
  },

  horizontalRule(state, node) {
    state.write("---")
    state.closeBlock(node)
  },

  hardBreak(state, node) {
    state.write("  \n")
    state.closeBlock(node)
  },

  image(state, node) {
    const alt = String(node.attrs.alt ?? "")
    const src = String(node.attrs.src ?? "")
    const caption = String(node.attrs.caption ?? "")
    state.write(`![${alt}](${src}${caption ? ` "${caption.replace(/"/g, "'")}"` : ""})`)
    state.closeBlock(node)
    const credit = String(node.attrs.credit ?? "")
    if (credit) {
      state.write(`*Photo: ${credit}*`)
      state.closeBlock(node)
    }
  },

  table(state, node) {
    const rows: string[][] = []
    node.forEach((row) => {
      const cells: string[] = []
      row.forEach((cell) => cells.push(cellText(state, cell)))
      rows.push(cells)
    })
    if (rows.length === 0) return
    const width = Math.max(...rows.map((row) => row.length))
    const pad = (row: string[]) => {
      const copy = [...row]
      while (copy.length < width) copy.push("")
      return `| ${copy.join(" | ")} |`
    }
    state.write(pad(rows[0]))
    state.ensureNewLine()
    state.write(`| ${Array.from({ length: width }, () => "---").join(" | ")} |`)
    state.ensureNewLine()
    for (const row of rows.slice(1)) {
      state.write(pad(row))
      state.ensureNewLine()
    }
    state.closeBlock(node)
  },

  callout(state, node) {
    const label = String(node.attrs.kind ?? "info")
    const heading = label.charAt(0).toUpperCase() + label.slice(1)
    state.write(`> **${heading}:** `)
    state.renderContent(node)
    state.closeBlock(node)
  },

  spoilerBlock(state, node) {
    const label = String(node.attrs.label ?? "Spoiler")
    state.write(`> **Spoiler: ${label}**`)
    state.ensureNewLine()
    state.write("> ")
    state.renderContent(node)
    state.closeBlock(node)
  },

  embed(state, node) {
    const provider = String(node.attrs.provider ?? "")
    const id = String(node.attrs.id ?? "")
    const url =
      provider === "youtube"
        ? `https://www.youtube.com/watch?v=${id}`
        : `https://x.com/i/status/${id}`
    state.write(`[Embedded ${provider} post](${url})`)
    state.closeBlock(node)
  },

  citation(state, node) {
    state.write(`[^${Number(node.attrs.index ?? 1)}]`)
  },

  infobox(state, node) {
    const title = String(node.attrs.title ?? "")
    if (title) {
      state.write(`**${title}**`)
      state.closeBlock(node)
    }
    for (const row of (node.attrs.rows ?? []) as { label?: string; value?: string }[]) {
      state.write(`- **${String(row.label ?? "")}:** ${String(row.value ?? "")}`)
      state.closeBlock(node)
    }
  },

  timeline(state, node) {
    const title = String(node.attrs.title ?? "")
    if (title) {
      state.write(`**${title}**`)
      state.closeBlock(node)
    }
    for (const item of (node.attrs.items ?? []) as { date?: string; label?: string; detail?: string }[]) {
      const detail = item.detail ? ` — ${String(item.detail)}` : ""
      state.write(`- **${String(item.date ?? "")}:** ${String(item.label ?? "")}${detail}`)
      state.closeBlock(node)
    }
  },

  comparison(state, node) {
    const columns = (node.attrs.columns ?? []) as string[]
    const rows = (node.attrs.rows ?? []) as { label?: string; values?: string[] }[]
    const title = String(node.attrs.title ?? "")
    if (title) {
      state.write(`**${title}**`)
      state.closeBlock(node)
    }
    if (columns.length === 0) return
    state.write(`| ${["", ...columns].join(" | ")} |`)
    state.ensureNewLine()
    state.write(`| ${Array.from({ length: columns.length + 1 }, () => "---").join(" | ")} |`)
    state.ensureNewLine()
    for (const row of rows) {
      const values = (row.values ?? []).map((value) => String(value))
      state.write(`| ${[String(row.label ?? ""), ...values].join(" | ")} |`)
      state.ensureNewLine()
    }
    state.closeBlock(node)
  },

  /**
   * A mention serialises as its plain label, with no link.
   *
   * Markdown is the fallback for RSS, the newsletter and search, none of which
   * resolve entity IDs, and a slug baked into markdown would go stale the first
   * time an entity is renamed. The label is the whole point of storing one.
   */
  entityMention(state, node) {
    const label = String(node.attrs.label ?? "")
    const options = (state as unknown as { options?: MarkdownProjectionOptions }).options
    const target = options?.entities?.[Number(node.attrs?.entityId ?? 0)]
    if (!target) {
      // No map: the label is the whole point of storing an id. See the note above.
      state.write(label)
      return
    }
    const href = `${TOPIC_LINK_BASE}/topics/${target.type}/${target.slug}`
    state.write(`[${label.replace(/\]/g, "\\]")}](${href})`)
  },

  /**
   * A before/after slider has no markdown equivalent. It projects as the two
   * pictures with their labels and credits, so a feed reader sees both frames
   * and the attribution even though the divider is gone.
   */
  imageCompare(state, node) {
    const title = String(node.attrs.title ?? "")
    if (title) {
      state.write(`**${title}**`)
      state.closeBlock(node)
    }
    for (const which of ["before", "after"] as const) {
      const src = String(node.attrs[`${which}Src`] ?? "")
      if (!src) continue
      const label = String(node.attrs[`${which}Label`] ?? (which === "before" ? "Before" : "After"))
      const alt = String(node.attrs[`${which}Alt`] ?? "")
      state.write(`![${label}: ${alt}](${src})`)
      state.closeBlock(node)
      const credit = String(node.attrs[`${which}Credit`] ?? "")
      if (credit) {
        state.write(`*${label}: ${credit}*`)
        state.closeBlock(node)
      }
    }
  },

  citationsList(state, node) {
    const items = Array.isArray(node.attrs.items) ? (node.attrs.items as { label: string; url: string }[]) : []
    items.forEach((item, index) => {
      state.write(`[^${index + 1}]: ${item.label} — ${item.url}`)
      state.ensureNewLine()
    })
    state.closeBlock(node)
  },
}

const marks = {
  // Keys are OUR schema's mark names; values are prosemirror-markdown's
  // serializers (it ships em/strong/code/link under those names).
  bold: defaultMarkdownSerializer.marks.strong,
  italic: defaultMarkdownSerializer.marks.em,
  code: defaultMarkdownSerializer.marks.code,
  link: defaultMarkdownSerializer.marks.link,
  strike: {
    open: "~~",
    close: "~~",
    mixable: true,
    expelEnclosingWhitespace: true,
  },
  // `ruby` has no mark spec on purpose: prosemirror-markdown marks only carry a
  // static open/close string, and a reading is per-word. `flattenRuby` below
  // writes "base (reading)" into the text before serialisation instead, which
  // is the projection the brief asks for. The reverse direction is lossy (the
  // parser cannot tell which half is the annotation) and documented in
  // docs/studio/REPORT-54.md.
}

export const studioMarkdownSerializer = new MarkdownSerializer(nodes, marks)

type JsonNodeLike = {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNodeLike[]
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
  text?: string
}

/**
 * Rewrites every ruby-marked text run as "base (reading)".
 *
 * Done on the JSON, not through a mark serializer, because a mark can only carry
 * one static string and the reading differs per word. The result is plain text,
 * so search, RSS and the newsletter all show the reading next to the word
 * instead of dropping it.
 */
export function flattenRuby<T>(input: T): T {
  const walk = (node: JsonNodeLike): JsonNodeLike => {
    const out: JsonNodeLike = { ...node }
    if (Array.isArray(node.content)) out.content = node.content.map(walk)
    if (Array.isArray(node.marks)) {
      const ruby = node.marks.find((mark) => mark.type === "ruby")
      if (ruby) {
        const reading = String(ruby.attrs?.reading ?? "").trim()
        if (reading) out.text = `${node.text ?? ""} (${reading})`
        const rest = node.marks.filter((mark) => mark.type !== "ruby")
        if (rest.length > 0) out.marks = rest
        else delete out.marks
      }
    }
    return out
  }
  return walk(input as unknown as JsonNodeLike) as unknown as T
}

/** Canonical JSON -> derived markdown. */
export function docToMarkdown(
  doc: StudioDoc | null | undefined,
  options: MarkdownProjectionOptions = {},
): string {
  if (!doc) return ""
  const node = studioSchema.nodeFromJSON(flattenRuby(doc))
  return studioMarkdownSerializer.serialize(node, { tightLists: true, ...options }).trim() + "\n"
}

// ---------------------------------------------------------------------------
// markdown -> JSON
// ---------------------------------------------------------------------------

const md = new MarkdownIt({ html: false, linkify: false, breaks: false })

type JsonNode = { type: string; attrs?: Record<string, unknown>; content?: JsonNode[]; marks?: unknown[]; text?: string }

const MARK_NAMES: Record<string, string> = {
  strong: "bold",
  em: "italic",
  s: "strike",
}

function inlineFromTokens(tokens: ReturnType<typeof md.parse>): JsonNode[] {
  const out: JsonNode[] = []
  const marks: { type: string; attrs?: Record<string, unknown> }[] = []
  let linkHref: string | null = null

  const push = (node: JsonNode) => {
    // ProseMirror rejects `{type:"text", text:""}` with a RangeError, and one
    // empty text node is enough to make an entire article fail to load in the
    // editor. Drop them here, at the only place they can be created.
    if (node.type === "text" && (node as { text?: string }).text === "") return
    if (marks.length > 0) node.marks = [...marks]
    out.push(node)
  }

  for (const token of tokens) {
    switch (token.type) {
      case "text":
        push({ type: "text", text: token.content })
        break
      case "code_inline_end":
        break
      case "softbreak":
        push({ type: "text", text: " " })
        break
      case "hardbreak":
        push({ type: "hardBreak" })
        break
      case "code_inline":
        push({ type: "text", text: token.content, marks: [{ type: "code" }] })
        break
      case "strong_open":
        marks.push({ type: "bold" })
        break
      case "em_open":
        marks.push({ type: "italic" })
        break
      case "s_open":
        marks.push({ type: "strike" })
        break
      case "strong_close":
      case "em_close":
      case "s_close":
        marks.pop()
        break
      case "link_open": {
        linkHref = token.attrGet("href") ?? ""
        if (linkHref) marks.push({ type: "link", attrs: { href: linkHref } })
        break
      }
      case "link_close":
        if (linkHref) marks.pop()
        linkHref = null
        break
      case "image":
        push({
          type: "image",
          attrs: {
            src: token.attrGet("src") ?? "",
            alt: token.content ?? "",
            credit: "",
            caption: token.attrGet("title") ?? "",
          },
        })
        break
      default:
        if (token.children) out.push(...inlineFromTokens(token.children))
        break
    }
  }
  return out
}

type Cursor = { tokens: ReturnType<typeof md.parse>; i: number }

function parseBlocks(cursor: Cursor, stop: string | null): JsonNode[] {
  const out: JsonNode[] = []
  const { tokens } = cursor

  while (cursor.i < tokens.length) {
    const token = tokens[cursor.i]
    if (stop && token.type === stop) return out

    switch (token.type) {
      case "heading_open": {
        const raw = Number(token.tag.replace("h", ""))
        const level = Math.min(Math.max(raw, 2), 3)
        const inline = tokens[cursor.i + 1]
        out.push({
          type: "heading",
          attrs: { level },
          content: inline ? inlineFromTokens(inline.children ?? []) : [],
        })
        cursor.i += 3
        break
      }
      case "paragraph_open": {
        const inline = tokens[cursor.i + 1]
        out.push({ type: "paragraph", content: inline ? inlineFromTokens(inline.children ?? []) : [] })
        cursor.i += 3
        break
      }
      case "blockquote_open": {
        cursor.i += 1
        const content = parseBlocks(cursor, "blockquote_close")
        cursor.i += 1
        out.push({ type: "blockquote", content: content.length > 0 ? content : [{ type: "paragraph" }] })
        break
      }
      case "bullet_list_open":
      case "ordered_list_open": {
        const ordered = token.type === "ordered_list_open"
        cursor.i += 1
        const items: JsonNode[] = []
        while (cursor.i < tokens.length) {
          const next = tokens[cursor.i]
          if (next.type === (ordered ? "ordered_list_close" : "bullet_list_close")) {
            cursor.i += 1
            break
          }
          if (next.type === "list_item_open") {
            cursor.i += 1
            const content = parseBlocks(cursor, "list_item_close")
            cursor.i += 1
            items.push({ type: "listItem", content: content.length > 0 ? content : [{ type: "paragraph" }] })
            continue
          }
          cursor.i += 1
        }
        out.push({
          type: ordered ? "orderedList" : "bulletList",
          content: items.length > 0 ? items : [{ type: "listItem", content: [{ type: "paragraph" }] }],
        })
        break
      }
      case "fence":
      case "code_block": {
        out.push({
          type: "codeBlock",
          attrs: { language: token.info?.trim() || null },
          content: token.content ? [{ type: "text", text: token.content.replace(/\n$/, "") }] : [],
        })
        cursor.i += 1
        break
      }
      case "hr":
        out.push({ type: "horizontalRule" })
        cursor.i += 1
        break
      case "table_open": {
        cursor.i += 1
        const rows: JsonNode[] = []
        let current: JsonNode[] | null = null
        while (cursor.i < tokens.length && tokens[cursor.i].type !== "table_close") {
          const inner = tokens[cursor.i]
          if (inner.type === "tr_open") {
            current = []
            // Advance, or a table row open would spin forever. A real post with
            // a GFM table hung the admin editor until this was fixed.
            cursor.i += 1
          } else if (inner.type === "tr_close") {
            if (current) rows.push({ type: "tableRow", content: current })
            current = null
            cursor.i += 1
          } else if (inner.type === "th_open" || inner.type === "td_open") {
            const inline = tokens[cursor.i + 1]
            const cell: JsonNode = {
              type: inner.type === "th_open" ? "tableHeader" : "tableCell",
              content: [{ type: "paragraph", content: inline ? inlineFromTokens(inline.children ?? []) : [] }],
            }
            current?.push(cell)
            cursor.i += 3
          } else {
            cursor.i += 1
          }
        }
        cursor.i += 1
        out.push({ type: "table", content: rows.length > 0 ? rows : [{ type: "tableRow", content: [] }] })
        break
      }
      case "html_block":
      case "html_inline":
        // Never imported: raw HTML is not part of the content model.
        cursor.i += 1
        break
      default:
        cursor.i += 1
        break
    }
  }
  return out
}

/** Markdown -> JSON. Never produces a node outside the schema. */
export function markdownToDoc(markdown: string, options: MarkdownImportOptions = {}): StudioDoc {
  const cursor: Cursor = { tokens: md.parse(markdown ?? "", {}), i: 0 }
  const content = parseBlocks(cursor, null)
  const doc = {
    type: "doc",
    content: content.length > 0 ? content : [{ type: "paragraph" }],
  }
  // A topic link that resolves is put back as the mention node the editor
  // inserted, so a markdown round trip keeps the link in the common case.
  const converted = options.topicLinks
    ? (convertTopicLinksInDoc(doc, options.topicLinks) as typeof doc)
    : doc
  return converted as unknown as StudioDoc
}

/** Normalises a topic link for the import map; re-exported for callers. */
export { normaliseTopicHref }

/**
 * Round-trip safety check used by the backfill path: convert markdown to JSON and
 * back, and report whether the result means the same thing.
 */
export function isLosslessMarkdownRoundTrip(markdown: string): boolean {
  const normalise = (value: string) =>
    value
      .replace(/\r\n/g, "\n")
      .replace(/[ \t]+$/gm, "")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  const once = normalise(markdown)
  const back = normalise(docToMarkdown(markdownToDoc(markdown)))
  return once === back
}

export function countWordsInDoc(doc: StudioDoc | null | undefined): number {
  if (!doc) return 0
  const node = studioSchema.nodeFromJSON(doc)
  const text = node.textBetween(0, node.content.size, " ", " ")
  return text.split(/\s+/).filter(Boolean).length
}
