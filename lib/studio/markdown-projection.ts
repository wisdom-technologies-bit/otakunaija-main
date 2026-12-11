/**
 * The markdown projection used where a link must survive.
 *
 * `posts.content` stays the label-only projection on purpose: search and the
 * archive should match the words, and a slug baked into the stored markdown goes
 * stale the moment a topic is renamed. RSS, the newsletter and any other
 * syndication target are different: a reader who clicks "Tokyo Ghoul" in a feed
 * should land on the topic page, not on nothing.
 *
 * So there are two entry points here, both server-only:
 *   - `markdownForSyndication(doc)` resolves the mentions in the document and
 *     emits an ABSOLUTE link for each one.
 *   - `markdownToDocWithMentions(markdown)` does the reverse: a
 *     `/topics/{type}/{slug}` link (relative or absolute) whose entity exists
 *     becomes an `entityMention` node again, so importing markdown keeps the
 *     link in the common case.
 *
 * Both directions are unit tested in tests/studio/mention-roundtrip.test.ts.
 */

import { docToMarkdown, markdownToDoc } from "./serialize-markdown"
import { mentionedEntityIds } from "./mentions"
import { normaliseTopicHref } from "./topic-links"
import { entityLinkMap, resolveEntityBySlug } from "@/lib/entities/queries"
import type { EntityType } from "@/lib/entities/types"
import type { StudioDoc } from "./schema"

/** JSON -> markdown with absolute topic links for every resolvable mention. */
export async function markdownForSyndication(doc: StudioDoc | null | undefined): Promise<string> {
  if (!doc) return ""
  const ids = mentionedEntityIds(doc)
  const entities = ids.length > 0 ? await entityLinkMap(ids) : {}
  return docToMarkdown(doc, { entities })
}

/** Every distinct topic path in a markdown string, in order of appearance. */
export function topicLinksInMarkdown(markdown: string): string[] {
  const found = new Set<string>()
  const pattern = /\]\(([^)\s]+)\)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(markdown ?? "")) !== null) {
    const normalised = normaliseTopicHref(match[1])
    if (normalised) found.add(normalised)
  }
  return [...found]
}

/**
 * markdown -> JSON, restoring mention nodes for topic links that still exist.
 *
 * A link to a topic that was merged follows the merge; a link to a topic that is
 * gone stays a plain link, because the words are the writer's and a dead page is
 * better than a silently deleted sentence.
 */
export async function markdownToDocWithMentions(markdown: string): Promise<StudioDoc> {
  const paths = topicLinksInMarkdown(markdown)
  const topicLinks = new Map<string, { entityId: number; label: string }>()

  for (const path of paths) {
    const [, , type, slug] = path.split("/")
    if (!type || !slug) continue
    try {
      const resolved = await resolveEntityBySlug(type as EntityType, slug)
      if (!resolved || resolved.entity.status !== "active") continue
      topicLinks.set(path, { entityId: resolved.entity.id, label: resolved.entity.name })
    } catch {
      // Feature detection inside resolveEntityBySlug already returns null when
      // the entity tables are missing; anything else must not break an import.
      continue
    }
  }

  return markdownToDoc(markdown, { topicLinks })
}
