/**
 * The fields an infobox offers per entity type.
 *
 * One list drives three things: the admin entity form, the infobox block's
 * "From entity" mode, and the reader's definition list. Adding a field in one
 * place makes it appear everywhere, which is the point.
 */
import type { EntityType } from "@/lib/entities/types"

export type FactFieldKind = "text" | "number" | "date" | "entity" | "entities" | "link" | "longtext"

export type FactField = {
  key: string
  label: string
  kind: FactFieldKind
  /** The entity type an `entity`/`entities` field points at, when it is fixed. */
  entityType?: EntityType
  hint?: string
}

export const INFOBOX_TEMPLATES: Record<EntityType, FactField[]> = {
  anime: [
    { key: "format", label: "Format", kind: "text", hint: "TV, Movie, OVA…" },
    { key: "episodes", label: "Episodes", kind: "number" },
    { key: "status", label: "Status", kind: "text", hint: "airing, finished, upcoming" },
    { key: "year", label: "Season / year", kind: "text" },
    { key: "studios", label: "Studio", kind: "entities", entityType: "studio" },
    { key: "source", label: "Source", kind: "text", hint: "manga, light novel, original" },
    { key: "director", label: "Director / staff", kind: "entities", entityType: "person" },
    { key: "genres", label: "Genres", kind: "text" },
  ],
  manga: [
    { key: "author", label: "Author", kind: "entities", entityType: "person" },
    { key: "artist", label: "Artist", kind: "entities", entityType: "person" },
    { key: "publisher", label: "Publisher", kind: "text" },
    { key: "volumes", label: "Volumes", kind: "number" },
    { key: "chapters", label: "Chapters", kind: "number" },
    { key: "status", label: "Status", kind: "text" },
    { key: "serialization", label: "Serialization", kind: "text" },
    { key: "genres", label: "Genres", kind: "text" },
  ],
  person: [
    { key: "role", label: "Role", kind: "text", hint: "director, voice actor, author…" },
    { key: "born", label: "Born", kind: "text" },
    { key: "known_for", label: "Known for", kind: "text" },
    { key: "works", label: "Works", kind: "entities" },
  ],
  studio: [
    { key: "founded", label: "Founded", kind: "text" },
    { key: "notable_works", label: "Notable works", kind: "entities", entityType: "anime" },
    { key: "location", label: "Location", kind: "text" },
  ],
  character: [
    { key: "series", label: "Series", kind: "entity", entityType: "anime" },
    { key: "voice_actors", label: "Voice actors", kind: "entities", entityType: "person" },
    { key: "first_appearance", label: "First appearance", kind: "text" },
  ],
  company: [
    { key: "founded", label: "Founded", kind: "text" },
    { key: "location", label: "Location", kind: "text" },
    { key: "website", label: "Website", kind: "link" },
  ],
  event: [
    { key: "date_range", label: "Date range", kind: "text" },
    { key: "location", label: "Location", kind: "text" },
    { key: "link", label: "Link", kind: "link" },
  ],
  topic: [
    { key: "also_known_as", label: "Also known as", kind: "text" },
    { key: "related", label: "Related", kind: "entities" },
  ],
}

export function templateFor(type: EntityType): FactField[] {
  return INFOBOX_TEMPLATES[type] ?? INFOBOX_TEMPLATES.topic
}

/** The label for a fact key, falling back to a tidied key for imported extras. */
export function labelForFact(type: EntityType, key: string): string {
  const field = templateFor(type).find((entry) => entry.key === key)
  if (field) return field.label
  return key
    .replace(/[_-]+/g, " ")
    .replace(/^\w/, (character) => character.toUpperCase())
}
