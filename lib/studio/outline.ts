import type { StudioDoc } from "@/lib/studio/schema"

/**
 * The document as sections, for the outline panel.
 *
 * A "section" is a heading and every block under it until the next heading of
 * the same or a higher level, which is what a writer means by "move this part
 * up": the heading and its body travel together, and a subsection stays with
 * its parent. Content before the first heading is its own section with no
 * title, so it cannot be orphaned by a reorder.
 *
 * Both functions are pure and return new arrays, so the editor can push the
 * result straight into ProseMirror and undo works normally.
 */

type Node = { type?: string; attrs?: Record<string, unknown>; content?: Node[]; text?: string }

export type OutlineSection = {
  /** Index of the heading node in the document, or -1 for the leading section. */
  index: number
  /** 0 for content before the first heading. */
  level: number
  /**
   * False for the opening words. They have no heading to carry them, so moving
   * them would merge them into whatever section lands first; the outline keeps
   * them pinned at the top instead.
   */
  movable: boolean
  title: string
  /** Index of the last node belonging to this section. */
  end: number
  words: number
}

function nodeText(node: Node): string {
  if (typeof node.text === "string") return node.text
  if (!Array.isArray(node.content)) return ""
  return node.content.map(nodeText).join(" ")
}

function countWords(nodes: Node[]): number {
  return nodes
    .map(nodeText)
    .join(" ")
    .split(/\s+/)
    .filter(Boolean).length
}

/**
 * Heading level, whichever way the document spells it: Tiptap stores
 * `{ type: "heading", attrs: { level } }`, while an imported or hand-written
 * document may use `h2`. Both mean the same thing to a writer.
 */
function headingLevel(node: Node): number {
  if (node.type === "heading") {
    const level = Number(node.attrs?.level ?? 2)
    return level >= 1 && level <= 6 ? level : 2
  }
  const match = /^h([1-6])$/.exec(node.type ?? "")
  return match ? Number(match[1]) : 0
}

export function documentSections(doc: StudioDoc | null): OutlineSection[] {
  const content = ((doc as unknown as Node | null)?.content ?? []) as Node[]
  const sections: OutlineSection[] = []
  let current: OutlineSection | null = null

  content.forEach((node, index) => {
    const level = headingLevel(node)
    if (level > 0) {
      if (current) sections.push({ ...current, end: index - 1 })
      current = { index, level, movable: true, title: nodeText(node).trim() || "Untitled heading", end: index, words: 0 }
      return
    }
    if (!current) {
      current = { index: -1, level: 0, movable: false, title: "Opening", end: index, words: 0 }
    }
    current.end = index
    current.words += countWords([node])
  })

  if (current) sections.push(current)
  return sections.filter((section) => section.end >= 0)
}

/** Nodes of one section, including its heading. */
function sectionNodes(content: Node[], section: OutlineSection): Node[] {
  const start = section.index === -1 ? 0 : section.index
  return content.slice(start, section.end + 1)
}

/**
 * Moves a section to a new position among the sections.
 *
 * `to` is the index in the CURRENT section list, so dragging the third section
 * onto the first puts it first. Returns the new document content, or null when
 * nothing would change.
 */
export function moveSection(doc: StudioDoc | null, from: number, to: number): Node[] | null {
  const content = ((doc as unknown as Node | null)?.content ?? []) as Node[]
  const sections = documentSections(doc)
  if (from < 0 || to < 0 || from >= sections.length || to >= sections.length) return null
  // The opening words stay where they are, and nothing can be dropped above them.
  if (!sections[from].movable) return null
  const floor = sections[0]?.movable === false ? 1 : 0
  const target = Math.max(floor, Math.min(to, sections.length - 1))
  if (target === from) return null

  const ordered = sections.map((section) => sectionNodes(content, section))
  const moved = ordered.splice(from, 1)[0]
  ordered.splice(target, 0, moved)
  return ordered.flat()
}

/** Title of the section a document position belongs to, for the status bar. */
export function sectionAt(doc: StudioDoc | null, index: number): OutlineSection | null {
  const sections = documentSections(doc)
  return (
    sections.find((section) => {
      const start = section.index === -1 ? 0 : section.index
      return index >= start && index <= section.end
    }) ?? null
  )
}
