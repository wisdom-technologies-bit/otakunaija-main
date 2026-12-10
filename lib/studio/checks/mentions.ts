/**
 * Mention guardrails (Prompt 53, 3.3).
 *
 * Pure functions over the document plus a small amount of context the caller
 * already has (the entity names on the site, and the status of the entities the
 * document mentions). Nothing here applies a change by itself: "Link it" is a
 * button the writer presses.
 */
import type { Finding } from "./index"

type JsonNode = {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
  text?: string
}

export type EntityTerm = { id: number; type: string; name: string; terms: string[] }

export type MentionContext = {
  /** Active entities, for plain-text detection. Empty disables that rule. */
  knownEntities?: EntityTerm[]
  /** Status of every entity the document mentions, by id. */
  entityStatusById?: Record<number, string>
}

/** Every mention node with the top-level block it sits in. */
function mentions(doc: JsonNode): { entityId: number; label: string; block: number; paragraph: number }[] {
  const out: { entityId: number; label: string; block: number; paragraph: number }[] = []
  const visit = (node: JsonNode, block: number, paragraph: number) => {
    if (node.type === "entityMention") {
      const entityId = Number(node.attrs?.entityId ?? 0)
      if (entityId > 0) out.push({ entityId, label: String(node.attrs?.label ?? ""), block, paragraph })
    }
    let index = 0
    for (const child of node.content ?? []) {
      const isParagraph = child.type === "paragraph"
      visit(child, block, isParagraph ? (paragraph === -1 ? index : paragraph) : paragraph)
      if (isParagraph) index += 1
    }
  }
  doc.content?.forEach((node, block) => visit(node, block, -1))
  return out
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

/** Text nodes that are plain prose: no headings, no code, no quotes. */
function proseText(doc: JsonNode): { text: string; block: number; linked: boolean }[] {
  const out: { text: string; block: number; linked: boolean }[] = []
  const visit = (node: JsonNode, block: number, skip: boolean) => {
    const type = node.type ?? ""
    const nowSkip = skip || type === "heading" || type === "codeBlock" || type === "blockquote" || type === "citationsList"
    if (type === "text" && !nowSkip) {
      const linked = (node.marks ?? []).some((mark) => mark.type === "link")
      out.push({ text: node.text ?? "", block, linked })
    }
    for (const child of node.content ?? []) visit(child, block, nowSkip)
  }
  doc.content?.forEach((node, block) => visit(node, block, false))
  return out
}

/**
 * The rules. Returns info/warn findings only: nothing here blocks a writer,
 * because "you could link this" is advice, not a defect.
 */
export function mentionFindings(doc: JsonNode, context: MentionContext): Finding[] {
  const findings: Finding[] = []
  const found = mentions(doc)

  // 1. A pending suggestion the writer used, still unapproved.
  const pending = found.filter((mention) => context.entityStatusById?.[mention.entityId] === "pending")
  if (pending.length > 0) {
    findings.push({
      id: "mention-pending",
      severity: "info",
      message: `${pending.length} mention${pending.length === 1 ? "" : "s"} point at an entity an editor has not approved yet. It shows as plain text until then.`,
      locate: pending[0].block,
    })
  }

  // 2. A mention of a hidden or merged entity.
  const stale = found.filter((mention) => {
    const status = context.entityStatusById?.[mention.entityId]
    return status === "hidden" || status === "merged"
  })
  if (stale.length > 0) {
    findings.push({
      id: "mention-stale",
      severity: "warn",
      message: `${stale.length} mention${stale.length === 1 ? "" : "s"} point at an entity that is hidden or merged. Re-link it to the surviving entity.`,
      locate: stale[0].block,
    })
  }

  // 3. The same entity more than once in one paragraph.
  const perParagraph = new Map<string, number>()
  for (const mention of found) {
    const key = `${mention.block}:${mention.paragraph}:${mention.entityId}`
    perParagraph.set(key, (perParagraph.get(key) ?? 0) + 1)
  }
  const repeated = [...perParagraph.values()].filter((count) => count > 1).length
  if (repeated > 0) {
    findings.push({
      id: "mention-repeated",
      severity: "info",
      message: `${repeated} paragraph${repeated === 1 ? "" : "s"} mention the same entity more than once. One link per paragraph reads better.`,
    })
  }

  // 4. Plain-text names that could be links.
  const known = context.knownEntities ?? []
  if (known.length > 0) {
    const alreadyMentioned = new Set(found.map((mention) => mention.entityId))
    const candidates: { name: string; block: number; entityId: number }[] = []
    const texts = proseText(doc)
    for (const entity of known) {
      if (alreadyMentioned.has(entity.id)) continue
      // Longest term first, so "One Piece Film Red" wins over "One Piece".
      const terms = [...new Set(entity.terms)].filter((term) => term.trim().length >= 3).sort((a, b) => b.length - a.length)
      for (const term of terms) {
        const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(term)})(?=$|[^\\p{L}\\p{N}])`, "u")
        const hit = texts.find((entry) => !entry.linked && pattern.test(entry.text))
        if (hit) {
          candidates.push({ name: entity.name, block: hit.block, entityId: entity.id })
          break
        }
      }
      if (candidates.length >= 5) break
    }
    if (candidates.length > 0) {
      findings.push({
        id: "mention-suggestions",
        severity: "info",
        message: `Not linked yet: ${candidates.map((candidate) => candidate.name).join(", ")}. Use "Link it" in the editor.`,
        locate: candidates[0].block,
      })
    }
  }

  return findings
}

/** The suggestions themselves, for the editor's one-click "Link it". */
export function mentionSuggestions(doc: JsonNode, context: MentionContext): { entityId: number; name: string; block: number }[] {
  const known = context.knownEntities ?? []
  if (known.length === 0) return []
  const found = new Set(mentions(doc).map((mention) => mention.entityId))
  const out: { entityId: number; name: string; block: number }[] = []
  const texts = proseText(doc)
  for (const entity of known) {
    if (found.has(entity.id)) continue
    const terms = [...new Set(entity.terms)].filter((term) => term.trim().length >= 3).sort((a, b) => b.length - a.length)
    for (const term of terms) {
      const pattern = new RegExp(`(^|[^\\p{L}\\p{N}])(${escapeRegExp(term)})(?=$|[^\\p{L}\\p{N}])`, "u")
      const hit = texts.find((entry) => !entry.linked && pattern.test(entry.text))
      if (hit) {
        out.push({ entityId: entity.id, name: entity.name, block: hit.block })
        break
      }
    }
  }
  return out
}
