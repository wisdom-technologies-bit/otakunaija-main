/**
 * AniList node -> one of our entities.
 *
 * Pure functions, no database and no network, so the mapping is tested directly
 * and a change to what we ask AniList for is a change to one obvious place.
 *
 * Two decisions live here that are worth knowing about:
 *
 * - `summary` is generated from the facts, in the site's one-line style
 *   ("TV · 2013 · 25 episodes · WIT STUDIO · Action, Drama"), never AniList's
 *   prose. An entity summary is our own sentence about the thing.
 * - `body_md` IS AniList's synopsis, stored as markdown with an attribution
 *   line and a link back to the entry, because that is the writing the reader
 *   came for and the credit is part of using it.
 */
import type { EventSeed } from "./events-seed"
import type { EntityFacts, EntityType } from "./types"

/** The table refuses more than ten aliases, so stop there. */
const MAX_ALIASES = 10
const SUMMARY_MAX = 300
const SYNOPSIS_MAX = 6000

/* ------------------------------------------------------------------ *
 * AniList node shapes (only the fields the queries ask for)
 * ------------------------------------------------------------------ */

export type AniListTitle = { romaji?: string | null; english?: string | null; native?: string | null }
type NamedNode = { id?: number | null; title?: AniListTitle | null }

export type MediaNode = {
  id?: number | null
  idMal?: number | null
  title?: AniListTitle | null
  synonyms?: string[] | null
  format?: string | null
  status?: string | null
  episodes?: number | null
  chapters?: number | null
  volumes?: number | null
  duration?: number | null
  seasonYear?: number | null
  startDate?: { year?: number | null } | null
  source?: string | null
  countryOfOrigin?: string | null
  genres?: string[] | null
  averageScore?: number | null
  coverImage?: { extraLarge?: string | null } | null
  description?: string | null
  siteUrl?: string | null
  studios?: { nodes?: { id?: number | null; name?: string | null }[] | null } | null
}

export type CharacterNode = {
  id?: number | null
  name?: { full?: string | null; native?: string | null; alternative?: string[] | null } | null
  description?: string | null
  image?: { large?: string | null } | null
  siteUrl?: string | null
  media?: { nodes?: NamedNode[] | null } | null
}

export type StaffNode = {
  id?: number | null
  name?: { full?: string | null; native?: string | null; alternative?: string[] | null } | null
  description?: string | null
  image?: { large?: string | null } | null
  primaryOccupations?: string[] | null
  dateOfBirth?: { year?: number | null } | null
  homeTown?: string | null
  siteUrl?: string | null
}

export type StudioNode = {
  id?: number | null
  name?: string | null
  isAnimationStudio?: boolean | null
  siteUrl?: string | null
  media?: { nodes?: NamedNode[] | null } | null
}

/* ------------------------------------------------------------------ *
 * One record, ready to write
 * ------------------------------------------------------------------ */

export type SyncRecord = {
  type: EntityType
  anilistId: number | null
  malId: number | null
  name: string
  nativeName: string | null
  aliases: string[]
  summary: string | null
  bodyMd: string | null
  facts: EntityFacts
  /** The AniList CDN cover, kept only long enough to upload it to Cloudinary. */
  coverUrl: string | null
  siteUrl: string | null
}

/* ------------------------------------------------------------------ *
 * Text helpers
 * ------------------------------------------------------------------ */

const FORMAT_LABEL: Record<string, string> = {
  TV: "TV",
  TV_SHORT: "TV short",
  MOVIE: "Movie",
  SPECIAL: "Special",
  OVA: "OVA",
  ONA: "ONA",
  MUSIC: "Music",
  MANGA: "Manga",
  NOVEL: "Light novel",
  ONE_SHOT: "One shot",
}

const STATUS_LABEL: Record<string, string> = {
  FINISHED: "finished",
  RELEASING: "airing",
  NOT_YET_RELEASED: "upcoming",
  CANCELLED: "cancelled",
  HIATUS: "hiatus",
}

function labelFrom(map: Record<string, string>, value: string | null | undefined): string | null {
  const key = (value ?? "").trim().toUpperCase()
  if (!key) return null
  return map[key] ?? key.toLowerCase().replace(/_/g, " ")
}

function text(value: unknown, max = 200): string | null {
  if (typeof value !== "string") return null
  const trimmed = value.trim()
  return trimmed ? trimmed.slice(0, max) : null
}

function numberOrNull(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null
}

/** Collapse to one line and cut on a word boundary, so a card never shows half a word. */
export function oneLine(value: string | null | undefined, max: number): string | null {
  if (typeof value !== "string") return null
  const flat = value.replace(/\s+/g, " ").trim()
  if (!flat) return null
  if (flat.length <= max) return flat
  const cut = flat.slice(0, max)
  const space = cut.lastIndexOf(" ")
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).trimEnd()}...`
}

/** The list-style line the site already uses: "TV · 2013 · 25 episodes · Wit Studio". */
function summaryFrom(parts: (string | number | null | undefined)[]): string | null {
  const bits = parts.map((part) => (part == null ? "" : String(part).trim())).filter(Boolean)
  if (bits.length === 0) return null
  return oneLine(bits.join(" · "), SUMMARY_MAX)
}

/**
 * AniList descriptions carry light HTML, `~!spoiler!~` markers and CRLF. We
 * store plain markdown: tags gone, spoiler markers unwrapped (the words stay),
 * blank runs collapsed.
 */
export function cleanSynopsis(html: string | null | undefined): string | null {
  if (typeof html !== "string" || !html.trim()) return null
  const plain = html
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h[1-6])>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/~!([\s\S]*?)!~/g, "$1")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0?39;/g, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  if (!plain) return null
  return plain.length > SYNOPSIS_MAX ? `${plain.slice(0, SYNOPSIS_MAX).trimEnd()}...` : plain
}

/**
 * The stored body: AniList's synopsis, then the attribution the licence needs.
 * The reader page renders this as markdown (ContributorMarkdown), so the credit
 * is a real link back to the entry it came from.
 */
export function synopsisBody(description: string | null | undefined, siteUrl: string | null | undefined): string | null {
  const synopsis = cleanSynopsis(description)
  if (!synopsis) return null
  const credit = text(siteUrl)
    ? `_Synopsis from [AniList](${text(siteUrl)}). Read the full entry on AniList._`
    : "_Synopsis from AniList._"
  return `${synopsis}\n\n---\n\n${credit}`
}

function firstTitle(title: AniListTitle | null | undefined): string | null {
  return text(title?.english) ?? text(title?.romaji) ?? text(title?.native)
}

/**
 * Words that make a subtitle a marker rather than a name. "Demon Slayer: Kimetsu
 * no Yaiba" answers to "Demon Slayer"; "Attack on Titan: The Movie" must not
 * start answering to "Attack on Titan", because that is the series.
 */
const GENERIC_TAIL = new Set([
  "movie",
  "film",
  "the movie",
  "ova",
  "ona",
  "special",
  "specials",
  "final season",
  "final chapter",
  "part",
  "season",
  "recap",
  "compilation",
  "picture drama",
  "short",
  "pilot",
])

/**
 * The part of a title before the colon, when it is how people actually write
 * it. Articles say "Demon Slayer"; AniList calls the entity "Demon Slayer:
 * Kimetsu no Yaiba", and without this the most obvious mention in the article
 * matches nothing. Titles whose tail is a release marker are left alone.
 */
function shortTitleAlias(name: string): string | null {
  const cut = name.indexOf(":")
  if (cut < 8) return null
  const head = oneLine(name.slice(0, cut), 120)
  const tail = oneLine(name.slice(cut + 1).replace(/^\s*/, ""), 120)
  if (!head || head.length < 8) return null
  if (!tail || GENERIC_TAIL.has(tail.toLowerCase())) return null
  return head
}

function aliasesFor(name: string, candidates: (string | null | undefined)[]): string[] {
  const seen = new Set<string>([name.trim().toLowerCase()])
  const out: string[] = []
  for (const raw of candidates) {
    const value = oneLine(raw, 120)
    if (!value) continue
    const key = value.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(value)
    if (out.length === MAX_ALIASES) break
  }
  return out
}

function anilistFact(siteUrl: string | null | undefined): EntityFacts {
  const href = text(siteUrl)
  // A link fact renders as its label on the infobox, and the body carries the
  // clickable credit, so a raw URL never lands in the fact list.
  return href ? { anilist: { kind: "link", href, label: "AniList" } } : {}
}

function studioNames(node: MediaNode): string[] {
  const nodes = node.studios?.nodes ?? []
  return nodes.map((studio) => text(studio.name, 120)).filter((name): name is string => Boolean(name))
}

/* ------------------------------------------------------------------ *
 * AniList node -> record
 * ------------------------------------------------------------------ */

export function recordFromMedia(kind: "anime" | "manga", node: MediaNode): SyncRecord | null {
  const name = firstTitle(node.title)
  const anilistId = numberOrNull(node.id)
  if (!name || !anilistId) return null

  const year = numberOrNull(node.seasonYear) ?? numberOrNull(node.startDate?.year)
  const format = labelFrom(FORMAT_LABEL, node.format)
  const status = labelFrom(STATUS_LABEL, node.status)
  const source = labelFrom({}, node.source)
  const genres = (node.genres ?? []).map((genre) => text(genre, 60)).filter((genre): genre is string => Boolean(genre))
  const studios = studioNames(node)
  const episodes = numberOrNull(node.episodes)
  const chapters = numberOrNull(node.chapters)
  const volumes = numberOrNull(node.volumes)
  const duration = numberOrNull(node.duration)

  const facts: EntityFacts = { ...anilistFact(node.siteUrl) }
  if (format) facts.format = format
  if (status) facts.status = status
  if (year) facts.year = year
  if (kind === "anime") {
    if (episodes) facts.episodes = episodes
    if (duration) facts.duration = `${duration} min`
    if (studios.length) facts.studios = studios
  } else {
    if (chapters) facts.chapters = chapters
    if (volumes) facts.volumes = volumes
  }
  if (source) facts.source = source
  if (genres.length) facts.genres = genres.slice(0, 8)
  if (numberOrNull(node.averageScore)) facts.average_score = Number(node.averageScore)

  const summary = summaryFrom([
    format,
    year,
    kind === "anime"
      ? episodes
        ? `${episodes} ${episodes === 1 ? "episode" : "episodes"}`
        : null
      : chapters
        ? `${chapters} chapters`
        : null,
    kind === "manga" && volumes ? `${volumes} volumes` : null,
    studios.join(", "),
    genres.slice(0, 3).join(", "),
  ])

  return {
    type: kind,
    anilistId,
    malId: numberOrNull(node.idMal),
    name,
    nativeName: text(node.title?.native),
    aliases: aliasesFor(name, [
      shortTitleAlias(name),
      node.title?.romaji,
      node.title?.english,
      ...(node.synonyms ?? []),
    ]),
    summary,
    bodyMd: synopsisBody(node.description, node.siteUrl),
    facts,
    coverUrl: text(node.coverImage?.extraLarge, 2048),
    siteUrl: text(node.siteUrl),
  }
}

export function recordFromCharacter(node: CharacterNode): SyncRecord | null {
  const anilistId = numberOrNull(node.id)
  const name = text(node.name?.full) ?? text(node.name?.alternative?.[0])
  if (!name || !anilistId) return null
  const series = firstTitle(node.media?.nodes?.[0]?.title)

  const facts: EntityFacts = { ...anilistFact(node.siteUrl) }
  if (series) facts.series = series

  return {
    type: "character",
    anilistId,
    malId: null,
    name,
    nativeName: text(node.name?.native),
    aliases: aliasesFor(name, node.name?.alternative ?? []),
    summary: summaryFrom(["Character", series]),
    bodyMd: synopsisBody(node.description, node.siteUrl),
    facts,
    coverUrl: text(node.image?.large, 2048),
    siteUrl: text(node.siteUrl),
  }
}

export function recordFromStaff(node: StaffNode): SyncRecord | null {
  const anilistId = numberOrNull(node.id)
  const name = text(node.name?.full) ?? text(node.name?.alternative?.[0])
  if (!name || !anilistId) return null

  const roles = (node.primaryOccupations ?? [])
    .map((role) => text(role, 60))
    .filter((role): role is string => Boolean(role))
    .slice(0, 3)
  const born = numberOrNull(node.dateOfBirth?.year)
  const homeTown = text(node.homeTown, 120)

  const facts: EntityFacts = { ...anilistFact(node.siteUrl) }
  if (roles.length) facts.role = roles.join(", ")
  if (born) facts.born = born
  if (homeTown) facts.home_town = homeTown

  return {
    type: "person",
    anilistId,
    malId: null,
    name,
    nativeName: text(node.name?.native),
    aliases: aliasesFor(name, node.name?.alternative ?? []),
    summary: summaryFrom([roles.join(", ") || "Person", born ? `born ${born}` : null, homeTown]),
    bodyMd: synopsisBody(node.description, node.siteUrl),
    facts,
    coverUrl: text(node.image?.large, 2048),
    siteUrl: text(node.siteUrl),
  }
}

/**
 * AniList calls both of these "studios": `isAnimationStudio` is what separates
 * an animation studio from a licensor or publisher (Kodansha, Netflix, Sanrio).
 * One record per node, and the caller keeps the ones whose type it asked for.
 */
export function recordFromStudio(node: StudioNode): SyncRecord | null {
  const anilistId = numberOrNull(node.id)
  const name = text(node.name)
  if (!name || !anilistId) return null

  const isAnimationStudio = node.isAnimationStudio !== false
  const works = (node.media?.nodes ?? [])
    .map((entry) => firstTitle(entry.title))
    .filter((title): title is string => Boolean(title))
    .slice(0, 3)

  const facts: EntityFacts = { ...anilistFact(node.siteUrl) }
  if (isAnimationStudio && works.length) facts.notable_works = works

  return {
    type: isAnimationStudio ? "studio" : "company",
    anilistId,
    malId: null,
    name,
    nativeName: null,
    aliases: [],
    summary: summaryFrom([isAnimationStudio ? "Animation studio" : "Production company or licensor", works.join(", ")]),
    bodyMd: null,
    facts,
    // AniList carries no image for a studio or a company, so this stays null on
    // purpose. remainingWork() knows, and does not count these as missing.
    coverUrl: null,
    siteUrl: text(node.siteUrl),
  }
}

export function recordFromGenre(genre: string): SyncRecord | null {
  const name = text(genre, 80)
  if (!name) return null
  return {
    type: "topic",
    anilistId: null,
    malId: null,
    name,
    nativeName: null,
    aliases: [],
    summary: `Anime and manga in the ${name} genre.`,
    bodyMd: null,
    facts: {},
    coverUrl: null,
    siteUrl: null,
  }
}

export function recordFromEvent(event: EventSeed): SyncRecord {
  const facts: EntityFacts = {}
  if (event.dateRange) facts.date_range = event.dateRange
  if (event.location) facts.location = event.location
  if (event.link) facts.link = { kind: "link", href: event.link, label: "Official site" }
  return {
    type: "event",
    anilistId: null,
    malId: null,
    name: event.name,
    nativeName: null,
    aliases: aliasesFor(event.name, event.aliases ?? []),
    summary: summaryFrom([event.location, event.dateRange]),
    bodyMd: null,
    facts,
    coverUrl: null,
    siteUrl: text(event.link),
  }
}
