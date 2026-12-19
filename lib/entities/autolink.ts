import { buildAhoCorasick, type AhoCorasick, type PatternMatch } from "./aho-corasick"

/**
 * Turns the first mention of an entity in an article body into a link to that
 * entity's topic page, the way Anime News Network links a studio or a voice
 * actor on first mention.
 *
 * Deliberate limits, because a wrong link is worse than no link:
 *
 * - Only the first mention of an entity per article. `linked` is shared across
 *   the article's chunks, and the chunks render in document order.
 * - Never inside a link, a heading, code, a table or raw HTML. Those subtrees
 *   are skipped whole rather than edited.
 * - Whole words only. "Anime" must not match inside "Animes", and a name is
 *   rejected when the neighbouring character is a letter or a digit.
 * - Names shorter than four characters are ignored. A three-letter alias is
 *   almost always a word in its own right.
 * - The longest match wins when two names start at the same place, so "Sakamoto
 *   Days" beats a bare "Sakamoto" alias.
 */

export type LinkableEntity = {
  id: number
  type: string
  slug: string
  terms: string[]
}

export type MdNode = {
  type: string
  value?: string
  url?: string
  title?: string | null
  children?: MdNode[]
  data?: Record<string, unknown>
}

export type EntityLinker = {
  entities: LinkableEntity[]
  terms: { entity: number; term: string }[]
  matcher: AhoCorasick
  /** Entity ids already linked somewhere in this article. */
  linked: Set<number>
}

/** Subtrees that are never edited. */
const SKIPPED = new Set([
  "link",
  "linkReference",
  "heading",
  "code",
  "inlineCode",
  "html",
  "image",
  "imageReference",
  "definition",
  "footnoteDefinition",
  "table",
])

const MIN_TERM_LENGTH = 4
const WORD_CHAR = /[\p{L}\p{N}]/u

export function entityHref(entity: Pick<LinkableEntity, "type" | "slug">): string {
  return `/topics/${entity.type}/${entity.slug}`
}

/**
 * Builds the automaton once per article. Pass the same linker to every chunk of
 * the body so the "first mention only" rule holds across the whole article and
 * the trie is not rebuilt for each paragraph.
 */
export function createEntityLinker(entities: LinkableEntity[]): EntityLinker {
  const terms: { entity: number; term: string }[] = []
  entities.forEach((entity, index) => {
    for (const raw of entity.terms) {
      const term = raw.trim()
      if (term.length >= MIN_TERM_LENGTH) terms.push({ entity: index, term })
    }
  })
  return {
    entities,
    terms,
    matcher: buildAhoCorasick(terms.map((entry) => entry.term)),
    linked: new Set<number>(),
  }
}

export function remarkEntityLinks(linker: EntityLinker) {
  return (tree: MdNode) => {
    if (linker.terms.length === 0) return
    rewrite(tree)
  }

  function rewrite(node: MdNode) {
    if (!node.children || node.children.length === 0) return
    const out: MdNode[] = []
    for (const child of node.children) {
      if (SKIPPED.has(child.type)) {
        out.push(child)
        continue
      }
      if (child.type === "text" && typeof child.value === "string") {
        out.push(...linkText(child.value))
        continue
      }
      rewrite(child)
      out.push(child)
    }
    node.children = out
  }

  function usable(hit: PatternMatch, text: string): boolean {
    const entry = linker.terms[hit.pattern]
    if (!entry) return false
    if (linker.linked.has(linker.entities[entry.entity].id)) return false
    const before = hit.start > 0 ? text[hit.start - 1] : ""
    const after = hit.end < text.length ? text[hit.end] : ""
    if (before && WORD_CHAR.test(before)) return false
    if (after && WORD_CHAR.test(after)) return false
    return true
  }

  function linkText(text: string): MdNode[] {
    const hits = linker.matcher
      .find(text)
      .filter((hit) => usable(hit, text))
      // Left to right, and the longest name wins a tie at the same start.
      .sort((a, b) => a.start - b.start || b.end - a.end)

    if (hits.length === 0) return [{ type: "text", value: text }]

    const parts: MdNode[] = []
    let cursor = 0
    for (const hit of hits) {
      if (hit.start < cursor) continue
      const entry = linker.terms[hit.pattern]
      const entity = linker.entities[entry.entity]
      if (linker.linked.has(entity.id)) continue
      if (hit.start > cursor) parts.push({ type: "text", value: text.slice(cursor, hit.start) })
      parts.push({
        type: "link",
        url: entityHref(entity),
        title: null,
        children: [{ type: "text", value: text.slice(hit.start, hit.end) }],
        data: { hProperties: { className: ["entity-link"] } },
      })
      linker.linked.add(entity.id)
      cursor = hit.end
    }
    if (cursor < text.length) parts.push({ type: "text", value: text.slice(cursor) })
    return parts
  }
}
