/**
 * The entity database: types shared by the admin screens, the picker, the
 * reader and the infobox block.
 *
 * An entity is a thing the site writes about (an anime, a person, a studio…).
 * Articles point at entities by ID, never by URL, so renaming an entity updates
 * every article at once.
 */

export const ENTITY_TYPES = [
  "anime",
  "manga",
  "person",
  "studio",
  "character",
  "company",
  "event",
  "topic",
] as const

export type EntityType = (typeof ENTITY_TYPES)[number]

export const ENTITY_STATUSES = ["active", "pending", "hidden", "merged"] as const
export type EntityStatus = (typeof ENTITY_STATUSES)[number]

export const ENTITY_TYPE_LABELS: Record<EntityType, string> = {
  anime: "Anime",
  manga: "Manga",
  person: "Person",
  studio: "Studio",
  character: "Character",
  company: "Company",
  event: "Event",
  topic: "Topic",
}

/**
 * A fact value: plain text, a number, a list of names, a link, or a pointer to
 * another entity.
 *
 * `string[]` is here because imported facts arrive as lists (an anime's
 * studios, its genres, a studio's notable works). The reader and the admin form
 * already render a list as a comma-joined line, so the type now says so instead
 * of the importer casting around it.
 */
export type FactValue =
  | string
  | number
  | string[]
  | { kind: "entity"; entityId: number; label: string }
  | { kind: "link"; href: string; label: string }
  | { kind: "entities"; items: { entityId: number; label: string }[] }

export type EntityFacts = Record<string, FactValue>

export type Entity = {
  id: number
  type: EntityType
  slug: string
  name: string
  nativeName: string | null
  aliases: string[]
  summary: string | null
  bodyMd: string | null
  imagePublicId: string | null
  imageUrl: string | null
  imageAlt: string | null
  imageCredit: string | null
  facts: EntityFacts
  anilistId: number | null
  malId: number | null
  tmdbId: number | null
  siteSeriesId: number | null
  status: EntityStatus
  mergedIntoId: number | null
  createdByType: "admin" | "contributor"
  createdBy: string | null
  createdAt: string
  updatedAt: string
}

/** What the picker needs: no body, no audit fields. */
export type EntitySummary = {
  id: number
  type: EntityType
  slug: string
  name: string
  nativeName: string | null
  summary: string | null
  imageUrl: string | null
  status: EntityStatus
  year: number | null
}

export type EntityMentionInput = { entityId: number; count: number; firstPosition: number }

export function isEntityType(value: unknown): value is EntityType {
  return typeof value === "string" && (ENTITY_TYPES as readonly string[]).includes(value)
}

export function isEntityStatus(value: unknown): value is EntityStatus {
  return typeof value === "string" && (ENTITY_STATUSES as readonly string[]).includes(value)
}

/** The year shown beside a name in the picker, when the facts carry one. */
export function entityYear(facts: EntityFacts): number | null {
  const raw = facts.year ?? facts.season_year ?? facts.born ?? facts.founded ?? facts.first_appearance
  if (typeof raw === "number") return raw
  if (typeof raw === "string") {
    const match = raw.match(/\b(19|20)\d{2}\b/)
    if (match) return Number(match[0])
  }
  return null
}

/** The one-line summary a hover card and the picker show. */
export function entityOneLiner(entity: Pick<Entity, "summary" | "facts" | "type">): string {
  if (entity.summary) return entity.summary
  const bits: string[] = []
  const format = entity.facts.format
  if (typeof format === "string") bits.push(format)
  const year = entityYear(entity.facts)
  if (year) bits.push(String(year))
  const status = entity.facts.status
  if (typeof status === "string") bits.push(status)
  return bits.join(" · ")
}
