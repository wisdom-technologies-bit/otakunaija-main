/**
 * Mentions: reading them out of a validated document, checking that each one
 * still points at a real entity, and rewriting the graph row for an article.
 *
 * The server NEVER accepts a list of mentions from the client. It walks the
 * validated JSON, which is the same document the reader will render, so the two
 * cannot disagree.
 */
import { entitiesAvailable, getEntityById, rewriteMentions } from "@/lib/entities/queries"
import type { EntityMentionInput } from "@/lib/entities/types"

type JsonNode = {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  text?: string
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
}

export type DocMention = EntityMentionInput

/** Every mention in the document, with a character position for ordering. */
export function collectMentions(doc: unknown): DocMention[] {
  const byId = new Map<number, DocMention>()
  let position = 0

  const walk = (node: JsonNode) => {
    if (node.type === "text") {
      position += (node.text ?? "").length
      return
    }
    if (node.type === "entityMention") {
      const entityId = Number(node.attrs?.entityId ?? 0)
      if (Number.isInteger(entityId) && entityId > 0) {
        const existing = byId.get(entityId)
        if (existing) existing.count += 1
        else byId.set(entityId, { entityId, count: 1, firstPosition: position })
      }
      const label = String(node.attrs?.label ?? "")
      position += label.length
      return
    }
    if (node.type === "image") position += 1
    for (const child of node.content ?? []) walk(child)
  }

  walk(doc as JsonNode)
  return [...byId.values()].sort((a, b) => a.firstPosition - b.firstPosition)
}

/** The entity ids a document mentions, in order of first appearance. */
export function mentionedEntityIds(doc: unknown): number[] {
  return collectMentions(doc).map((mention) => mention.entityId)
}

/**
 * Keeps the mentions that point at an entity the author may reference:
 * ACTIVE for everyone, PENDING only when the author proposed it.
 *
 * A mention that fails is turned back into plain text (the label), not deleted:
 * the words the writer typed stay on the page, only the link goes.
 */
export async function checkMentions(
  doc: unknown,
  options: { contributorId?: number | null } = {},
): Promise<{ mentions: DocMention[]; doc: unknown; stripped: number[] }> {
  const mentions = collectMentions(doc)
  if (mentions.length === 0) return { mentions, doc, stripped: [] }
  if (!(await entitiesAvailable())) return { mentions: [], doc: stripMentions(doc, new Set()), stripped: mentions.map((m) => m.entityId) }

  const allowed = new Set<number>()
  const stripped: number[] = []
  for (const mention of mentions) {
    const entity = await getEntityById(mention.entityId)
    const isActive = entity?.status === "active"
    const isOwnPending =
      entity?.status === "pending" &&
      entity.createdByType === "contributor" &&
      options.contributorId != null &&
      entity.createdBy === String(options.contributorId)
    if (entity && (isActive || isOwnPending)) allowed.add(mention.entityId)
    else stripped.push(mention.entityId)
  }

  const cleaned = stripped.length > 0 ? stripMentions(doc, allowed) : doc
  return {
    mentions: mentions.filter((mention) => allowed.has(mention.entityId)),
    doc: cleaned,
    stripped,
  }
}

/** Replaces disallowed mention nodes with a plain text node of their label. */
export function stripMentions(doc: unknown, allowed: Set<number>): unknown {
  const visit = (node: JsonNode): JsonNode => {
    if (node.type === "entityMention") {
      const entityId = Number(node.attrs?.entityId ?? 0)
      if (allowed.has(entityId)) return node
      return { type: "text", text: String(node.attrs?.label ?? "") }
    }
    if (!node.content) return node
    const content: JsonNode[] = []
    for (const child of node.content) {
      const next = visit(child)
      // Two adjacent text nodes would be merged by ProseMirror anyway; keep the
      // document valid here so the validator never sees a surprise.
      const previous = content[content.length - 1]
      if (next.type === "text" && previous?.type === "text") {
        previous.text = `${previous.text ?? ""}${next.text ?? ""}`
        continue
      }
      content.push(next)
    }
    return { ...node, content }
  }
  return visit(doc as JsonNode)
}

/** Writes the article's mention rows. Empty list = removed from every entity page. */
export async function syncMentions(
  sourceType: "post" | "submission",
  sourceId: number,
  mentions: DocMention[],
): Promise<boolean> {
  return rewriteMentions(sourceType, sourceId, mentions)
}
