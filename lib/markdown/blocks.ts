/**
 * Boxes in article markdown.
 *
 * News posts render through `LegacyPostMarkdown`, which understands plain
 * markdown only, so a box has to be written as a marker rather than as a studio
 * node or raw HTML:
 *
 *     :::update New date
 *     The premiere moves to April 2.
 *     :::
 *
 * A pull quote uses the same marker with `quote` as its kind, and the slot after
 * the kind holds the attribution:
 *
 *     :::quote Hayao Miyazaki, director
 *     Animation is not a genre for kids.
 *     :::
 *
 * The marker becomes a single element here (an `aside` for a callout, a
 * `blockquote` for a quote), so nothing is stored as HTML and the legacy
 * renderer needs no allow-list. Blank lines around the block are optional: the
 * marker is cut out of whatever paragraph it starts in. An unknown kind, such
 * as `:::sidebar`, is left alone and shows as text.
 */

export const CALLOUT_KINDS = ["note", "update", "warning", "correction"] as const

/** A pull quote is a marker too, but it draws as a quotation, not a box. */
export const QUOTE_KIND = "quote"

export type CalloutKind = (typeof CALLOUT_KINDS)[number]

export const CALLOUT_LABELS: Record<CalloutKind, string> = {
  note: "Note",
  update: "Update",
  warning: "Warning",
  correction: "Correction",
}

export function isCalloutKind(value: unknown): value is CalloutKind {
  return typeof value === "string" && (CALLOUT_KINDS as readonly string[]).includes(value)
}

export type BlockKind = CalloutKind | typeof QUOTE_KIND

export function isBlockKind(value: unknown): value is BlockKind {
  return value === QUOTE_KIND || isCalloutKind(value)
}

const OPEN = /^:::[ \t]*([A-Za-z]+)(?:[ \t]+([^\n]+))?\n?/
const CLOSE = /(?:^|\n):::[ \t]*$/

type MdNode = { type: string; value?: string; children?: MdNode[]; data?: Record<string, unknown> }

function plainText(node: MdNode): string {
  if (typeof node.value === "string") return node.value
  return (node.children ?? []).map(plainText).join("")
}

function hasText(node: MdNode): boolean {
  return plainText(node).trim().length > 0
}

/**
 * Removes the characters in [from, to) of a node's text, walking into inline
 * children so emphasis and links inside the block survive the cut.
 */
function cutText(node: MdNode, from: number, to: number): void {
  if (to <= from) return
  if (typeof node.value === "string") {
    const value = node.value
    const start = Math.max(0, from)
    const end = Math.min(value.length, to)
    node.value = value.slice(0, start) + value.slice(Math.max(end, start))
    return
  }

  let offset = 0
  for (const child of node.children ?? []) {
    const length = plainText(child).length
    cutText(child, from - offset, to - offset)
    offset += length
  }
}

type OpenMarker = { kind: BlockKind; title: string; length: number }

function readOpen(node: MdNode): OpenMarker | null {
  if (node.type !== "paragraph") return null
  const match = plainText(node).match(OPEN)
  if (!match) return null
  const kind = match[1].toLowerCase()
  if (!isBlockKind(kind)) return null
  return { kind, title: (match[2] ?? "").trim(), length: match[0].length }
}

/**
 * Index where a closing marker starts, or -1. Any block can end with one: an
 * editor who writes a list inside a box leaves the marker at the end of the
 * last list item, so the search follows the whole subtree.
 */
function closeIndex(node: MdNode): number {
  const text = plainText(node)
  const match = text.match(CLOSE)
  if (!match || match.index === undefined) return -1
  return match.index + (match[0].startsWith("\n") ? 1 : 0)
}

function blockNode(kind: BlockKind, title: string, children: MdNode[]): MdNode {
  if (kind === QUOTE_KIND) {
    return {
      type: "pullQuote",
      data: {
        hName: "blockquote",
        hProperties: {
          "data-pullquote": "true",
          ...(title ? { "data-pullquote-by": title } : {}),
          className: "article-pull-quote",
        },
      },
      children,
    }
  }

  return {
    type: "callout",
    data: {
      hName: "aside",
      hProperties: {
        "data-callout": kind,
        ...(title ? { "data-callout-title": title } : {}),
        className: `article-callout article-callout-${kind}`,
      },
    },
    children,
  }
}

/** Rewrites `:::kind` blocks into a box or a quotation. Runs on the mdast tree. */
export function remarkArticleBlocks() {
  function walk(node: MdNode) {
    if (node.children) node.children = rewrite(node.children)
  }

  function rewrite(children: MdNode[]): MdNode[] {
    const out: MdNode[] = []

    for (let i = 0; i < children.length; i += 1) {
      const node = children[i]
      const open = readOpen(node)

      if (!open) {
        walk(node)
        out.push(node)
        continue
      }

      cutText(node, 0, open.length)
      const inner: MdNode[] = []
      let closed = false

      if (hasText(node)) {
        const start = closeIndex(node)
        if (start >= 0) {
          cutText(node, start, plainText(node).length)
          closed = true
        }
        if (hasText(node)) inner.push(node)
      }

      if (!closed) {
        i += 1
        for (; i < children.length; i += 1) {
          const next = children[i]
          const start = closeIndex(next)
          if (start >= 0) {
            cutText(next, start, plainText(next).length)
            if (hasText(next)) inner.push(next)
            closed = true
            break
          }
          walk(next)
          inner.push(next)
        }
      }

      out.push(blockNode(open.kind, open.title, inner))
    }

    return out
  }

  return (tree: MdNode) => walk(tree)
}
