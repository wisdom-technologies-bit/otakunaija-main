/**
 * Topic links, and the markdown round trip for mentions (prompt 54, Part 1.7).
 *
 * CLIENT-SAFE ON PURPOSE. `lib/studio/serialize-markdown.ts` is imported by the
 * editor, which runs in the browser, so this module must not reach the database.
 * The DB-backed halves live in `lib/studio/markdown-projection.ts`.
 *
 * The problem this solves: a markdown round trip used to lose a mention. The
 * projection wrote the label and the import read it back as plain text, so an
 * article that went out to markdown and came back stopped linking its topics.
 */


/** The absolute form of a topic page. One place, so RSS and the newsletter agree. */
type JsonNode = {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  text?: string
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
}

export const TOPIC_LINK_BASE = "https://otakunaija.name.ng"

export function topicHref(type: string, slug: string): string {
  return `${TOPIC_LINK_BASE}/topics/${type}/${slug}`
}

/**
 * Reduces any of the forms a topic link arrives in to `/topics/{type}/{slug}`:
 * our absolute URL, the local dev origin, or a bare path. Anything else is null.
 */
export function normaliseTopicHref(href: string): string | null {
  const raw = (href ?? "").trim()
  if (!raw) return null
  let path = raw
  try {
    if (/^https?:\/\//i.test(raw)) path = new URL(raw).pathname
  } catch {
    return null
  }
  const match = path.match(/^\/topics\/([a-z0-9-]+)\/([a-z0-9-]+)\/?$/i)
  if (!match) return null
  return `/topics/${match[1].toLowerCase()}/${match[2].toLowerCase()}`
}

/**
 * Turns `[Tokyo Ghoul](/topics/anime/tokyo-ghoul)` back into an entityMention.
 *
 * A markdown round trip used to lose the link: the projection wrote the label
 * and the import read it back as plain text, so an article that went out to
 * markdown and came back stopped linking its topics. When the caller supplies
 * the resolved entities (`topicLinks`), consecutive text nodes sharing a topic
 * link are merged into one mention node, which is exactly what the editor
 * inserted in the first place.
 *
 * A link to a topic that no longer exists is left alone as a normal link: the
 * words stay, and the reader is not sent to a dead page.
 */
export function convertTopicLinksInDoc(
  doc: unknown,
  topicLinks: Map<string, { entityId: number; label: string }>,
): unknown {
  if (topicLinks.size === 0) return doc

  const hrefOf = (node: JsonNode): string | null => {
    for (const mark of node.marks ?? []) {
      if (mark.type !== "link") continue
      const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : ""
      return normaliseTopicHref(href)
    }
    return null
  }

  const visit = (node: JsonNode): JsonNode => {
    if (!node.content) return node
    const out: JsonNode[] = []
    let run: { href: string; text: string } | null = null

    const flush = () => {
      if (!run) return
      const target = topicLinks.get(run.href)
      if (target && run.text.trim().length > 0) {
        out.push({
          type: "entityMention",
          attrs: { entityId: target.entityId, label: target.label || run.text },
        })
      } else {
        out.push({
          type: "text",
          text: run.text,
          marks: [{ type: "link", attrs: { href: run.href } }],
        })
      }
      run = null
    }

    for (const child of node.content) {
      const href = child.type === "text" ? hrefOf(child) : null
      if (href && topicLinks.has(href)) {
        if (run && run.href === href) run.text += child.text ?? ""
        else {
          flush()
          run = { href, text: child.text ?? "" }
        }
        continue
      }
      flush()
      out.push(visit(child))
    }
    flush()
    return { ...node, content: out }
  }

  return visit(doc as JsonNode)
}
