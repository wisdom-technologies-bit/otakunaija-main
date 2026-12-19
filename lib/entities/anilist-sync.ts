/**
 * Filling the entity database from AniList.
 *
 * Three jobs live here, and the cron route picks between them:
 *
 *   sweep    walks AniList's popularity order and inserts/refreshes records.
 *   refresh  re-fetches the rows we already have, by id, and fills them in.
 *   link     points anime entities at the matching `series` row.
 *
 * Why the sweep alone is not enough: the first version of this file asked
 * AniList for `id, title, synonyms, format, seasonYear` and wrote six columns,
 * so every row arrived with no summary, no synopsis, no image and no MAL id.
 * The query below asks for the whole record, and the writers fill every column
 * the table has.
 *
 * Rules this file keeps:
 *
 * - AniList is reached only through `fetchAniList` (lib/entities/anilist.ts),
 *   which goes through the shared safe fetcher and the shared throttle. No bare
 *   `fetch` to a remote host anywhere in the entity code.
 * - Covers are re-uploaded to Cloudinary, never hotlinked, so a cover cannot
 *   vanish or change under a published page. Uploads are budgeted per run
 *   because a run has a 60 second ceiling; whatever is skipped is picked up by
 *   the next sweep or by `refresh`.
 * - A human's writing always wins: `summary` and `body_md` are only filled when
 *   they are empty (COALESCE), `facts` are merged key by key, and an existing
 *   `image_url` is never replaced.
 * - Idempotent on `(type, anilist_id)`, and every failure is logged once with
 *   its real message instead of being reported as a slug collision.
 */
import { sql } from "@/lib/db"
import { fetchAniList } from "./anilist"
import { entitiesAvailable, slugifyEntity } from "./queries"
import { EVENT_SEED } from "./events-seed"
import {
  oneLine,
  recordFromCharacter,
  recordFromEvent,
  recordFromGenre,
  recordFromMedia,
  recordFromStaff,
  recordFromStudio,
  type CharacterNode,
  type MediaNode,
  type StaffNode,
  type StudioNode,
  type SyncRecord,
} from "./anilist-map"
import { fetchRemoteImage, parseImportUrl } from "@/lib/studio/import-image"
import { isCloudinaryConfigured, uploadImageBuffer } from "@/lib/cloudinary"
import type { DnsResolver, SafeFetchTransport } from "@/lib/net/safe-fetch"

/* ------------------------------------------------------------------ *
 * Limits
 * ------------------------------------------------------------------ */

/** AniList serves at most page * perPage = 5000 rows for any collection. */
const ANILIST_PAGE_CAP = 5000
const PAGE_DELAY_MS = 800
const COVER_MAX_BYTES = 4 * 1024 * 1024
const COVER_BUDGET_DEFAULT = 20
const COVER_BUDGET_MAX = 40
/** How many ids one AniList `id_in` request carries. */
const ID_BATCH = 50
const ACTOR = "anilist-sync"

export type AniListDeps = {
  transport?: SafeFetchTransport
  resolver?: DnsResolver
}

/* ------------------------------------------------------------------ *
 * Kinds and queries
 * ------------------------------------------------------------------ */

export type SyncKind = "anime" | "manga" | "character" | "staff" | "studio" | "company" | "topic" | "event"

export const SYNC_KINDS: SyncKind[] = [
  "anime",
  "manga",
  "character",
  "staff",
  "studio",
  "company",
  "topic",
  "event",
]

/**
 * The order a sweep runs in, which is not the order the list above reads in.
 * Studios and media come before characters, because a character's series and an
 * anime's studio are facts that point at rows the earlier kinds create.
 */
const SWEEP_ORDER: SyncKind[] = ["studio", "company", "anime", "manga", "character", "staff", "topic", "event"]

/** AniList collections: several kinds can share one, so one fetch serves both. */
type Collection = "anime" | "manga" | "character" | "staff" | "studios" | "genres"

const COLLECTION_OF: Record<SyncKind, Collection> = {
  anime: "anime",
  manga: "manga",
  character: "character",
  staff: "staff",
  studio: "studios",
  company: "studios",
  topic: "genres",
  event: "genres",
}

const MEDIA_FIELDS = `
  id
  idMal
  title { romaji english native }
  synonyms
  format
  status
  episodes
  chapters
  volumes
  duration
  seasonYear
  startDate { year }
  source
  countryOfOrigin
  genres
  averageScore
  popularity
  coverImage { extraLarge }
  description(asHtml: false)
  siteUrl
  studios(isMain: true) { nodes { id name } }
`

const QUERIES: Record<Exclude<Collection, "genres">, string> = {
  anime: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      media(type: ANIME, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
    }
  }`,
  manga: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      media(type: MANGA, sort: POPULARITY_DESC) { ${MEDIA_FIELDS} }
    }
  }`,
  character: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      characters(sort: FAVOURITES_DESC) {
        id
        name { full native alternative }
        description(asHtml: false)
        siteUrl
        media(perPage: 1, sort: POPULARITY_DESC) { nodes { id title { romaji english } } }
      }
    }
  }`,
  staff: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      staff(sort: FAVOURITES_DESC) {
        id
        name { full native alternative }
        description(asHtml: false)
        primaryOccupations
        dateOfBirth { year }
        homeTown
        siteUrl
      }
    }
  }`,
  studios: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      studios(sort: FAVOURITES_DESC) {
        id
        name
        isAnimationStudio
        siteUrl
        media(perPage: 3, sort: POPULARITY_DESC) { nodes { id title { romaji english } } }
      }
    }
  }`,
}

/** The same records, fetched by id, for the refresh pass. */
const BY_ID_QUERIES: Record<Exclude<Collection, "genres">, string> = {
  anime: `query ($ids: [Int]) {
    Page(perPage: 50) { media(type: ANIME, id_in: $ids) { ${MEDIA_FIELDS} } }
  }`,
  manga: `query ($ids: [Int]) {
    Page(perPage: 50) { media(type: MANGA, id_in: $ids) { ${MEDIA_FIELDS} } }
  }`,
  character: `query ($ids: [Int]) {
    Page(perPage: 50) {
      characters(id_in: $ids) {
        id
        name { full native alternative }
        description(asHtml: false)
        siteUrl
        media(perPage: 1, sort: POPULARITY_DESC) { nodes { id title { romaji english } } }
      }
    }
  }`,
  staff: `query ($ids: [Int]) {
    Page(perPage: 50) {
      staff(id_in: $ids) {
        id
        name { full native alternative }
        description(asHtml: false)
        primaryOccupations
        dateOfBirth { year }
        homeTown
        siteUrl
      }
    }
  }`,
  studios: `query ($ids: [Int]) {
    Page(perPage: 50) {
      studios(id_in: $ids) {
        id
        name
        isAnimationStudio
        siteUrl
        media(perPage: 3, sort: POPULARITY_DESC) { nodes { id title { romaji english } } }
      }
    }
  }`,
}

/* ------------------------------------------------------------------ *
 * Errors, logged once per distinct message
 * ------------------------------------------------------------------ */

const logged = new Set<string>()
function logOnce(message: string, detail?: unknown): void {
  if (logged.has(message)) return
  logged.add(message)
  console.warn(`[entities-sync] ${message}`, detail ?? "")
}

/** Test hook: let a later run log the same failure again. */
export function resetSyncLog(): void {
  logged.clear()
}

function isUniqueViolation(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "23505"
}

/** The real message, including the plain objects some libraries reject with. */
function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (typeof error === "object" && error !== null) {
    const message = (error as { message?: unknown }).message
    if (typeof message === "string" && message.trim()) return message
    try {
      return JSON.stringify(error)
    } catch {
      return "unprintable error"
    }
  }
  return String(error)
}

/* ------------------------------------------------------------------ *
 * Writers
 * ------------------------------------------------------------------ */

export type WriteOutcome = "inserted" | "updated" | "failed"

type WriteResult = { outcome: WriteOutcome; imageUrl: string | null }

/**
 * Inserts or refreshes one AniList-backed row.
 *
 * The conflict target is `(type, anilist_id)`, so a second run updates instead
 * of duplicating. What it will not do: overwrite a summary or a body somebody
 * wrote (COALESCE), drop a fact a human added (jsonb merge), or replace an
 * image that is already there.
 */
export async function upsertAniListRecord(record: SyncRecord): Promise<WriteResult> {
  const anilistId = record.anilistId
  if (!anilistId) return { outcome: "failed", imageUrl: null }

  /*
   * A studio that AniList now flags as a licensor (or the other way round) has
   * to MOVE type, not gain a twin: `(type, anilist_id)` is unique, so inserting
   * the new type would leave two rows for one AniList entry.
   */
  if (record.type === "studio" || record.type === "company") {
    try {
      await sql`
        UPDATE entities SET type = ${record.type}, updated_at = now()
         WHERE anilist_id = ${anilistId} AND type IN ('studio','company') AND type <> ${record.type}
      `
    } catch (error) {
      logOnce(`could not re-type anilist ${anilistId}: ${errorMessage(error)}`)
    }
  }

  const attempt = async (slug: string): Promise<WriteResult> => {
    const rows = (await sql`
      INSERT INTO entities (
        type, slug, name, native_name, aliases, summary, body_md, facts,
        anilist_id, mal_id, status, created_by_type, created_by
      ) VALUES (
        ${record.type}, ${slug}, ${record.name}, ${record.nativeName}, ${record.aliases},
        ${record.summary}, ${record.bodyMd}, ${JSON.stringify(record.facts)}::jsonb,
        ${anilistId}, ${record.malId}, 'active', 'admin', ${ACTOR}
      )
      ON CONFLICT (type, anilist_id) WHERE anilist_id IS NOT NULL
      DO UPDATE SET
        name = EXCLUDED.name,
        native_name = EXCLUDED.native_name,
        aliases = EXCLUDED.aliases,
        summary = COALESCE(entities.summary, EXCLUDED.summary),
        body_md = COALESCE(entities.body_md, EXCLUDED.body_md),
        facts = entities.facts || EXCLUDED.facts,
        mal_id = COALESCE(EXCLUDED.mal_id, entities.mal_id),
        updated_at = NOW()
      RETURNING (xmax = 0) AS inserted, image_url
    `) as { inserted: boolean; image_url: string | null }[]
    return {
      outcome: rows[0]?.inserted ? "inserted" : "updated",
      imageUrl: rows[0]?.image_url ?? null,
    }
  }

  try {
    return await attempt(slugifyEntity(record.name))
  } catch (error) {
    if (!isUniqueViolation(error)) {
      logOnce(`anilist ${anilistId} (${record.type}) could not be written: ${errorMessage(error)}`)
      return { outcome: "failed", imageUrl: null }
    }
    // Another entity already owns this slug (a different AniList id with the
    // same name). Retry once with the id appended so the URL stays readable.
    try {
      return await attempt(`${slugifyEntity(record.name)}-${anilistId}`)
    } catch (retryError) {
      logOnce(`anilist ${anilistId} (${record.type}) could not be written: ${errorMessage(retryError)}`)
      return { outcome: "failed", imageUrl: null }
    }
  }
}

/** Events and topics have no AniList id: they are keyed by type and slug. */
export async function upsertSeedRecord(record: SyncRecord): Promise<WriteOutcome> {
  const slug = slugifyEntity(record.name)
  try {
    const rows = (await sql`
      INSERT INTO entities (
        type, slug, name, native_name, aliases, summary, body_md, facts,
        status, created_by_type, created_by
      ) VALUES (
        ${record.type}, ${slug}, ${record.name}, ${record.nativeName}, ${record.aliases},
        ${record.summary}, ${record.bodyMd}, ${JSON.stringify(record.facts)}::jsonb,
        'active', 'admin', ${ACTOR}
      )
      ON CONFLICT (type, slug)
      DO UPDATE SET
        aliases = EXCLUDED.aliases,
        summary = COALESCE(entities.summary, EXCLUDED.summary),
        body_md = COALESCE(entities.body_md, EXCLUDED.body_md),
        facts = entities.facts || EXCLUDED.facts,
        updated_at = NOW()
      RETURNING (xmax = 0) AS inserted
    `) as { inserted: boolean }[]
    return rows[0]?.inserted ? "inserted" : "updated"
  } catch (error) {
    logOnce(`${record.type} "${record.name}" could not be written: ${errorMessage(error)}`)
    return "failed"
  }
}

/**
 * Fetches the AniList cover, re-uploads it to Cloudinary and attaches it.
 *
 * Never hotlinks, and never replaces an image that is already set: `image_url
 * IS NULL` is in the WHERE, so a picture an editor chose survives every sync.
 */
export async function attachCover(record: SyncRecord): Promise<boolean> {
  if (!record.anilistId || !record.coverUrl) return false
  if (!isCloudinaryConfigured()) return false
  const parsed = parseImportUrl(record.coverUrl)
  if (!parsed) return false
  const image = await fetchRemoteImage(parsed, { limit: COVER_MAX_BYTES })
  if (!image.ok) {
    logOnce(`cover for anilist ${record.anilistId} could not be fetched: ${image.error}`)
    return false
  }
  try {
    const uploaded = await uploadImageBuffer(image.buffer, "otakunaija/entities", { stripMetadata: true })
    const rows = (await sql`
      UPDATE entities
         SET image_url = ${uploaded.url},
             image_public_id = ${uploaded.publicId},
             image_alt = ${oneLine(record.name, 200) ?? record.name},
             image_credit = 'AniList',
             updated_at = now()
       WHERE anilist_id = ${record.anilistId} AND type = ${record.type} AND image_url IS NULL
      RETURNING id
    `) as { id: number }[]
    return Boolean(rows[0])
  } catch (error) {
    logOnce(`cover for anilist ${record.anilistId} could not be stored: ${errorMessage(error)}`)
    return false
  }
}

/* ------------------------------------------------------------------ *
 * Sweep cursor
 * ------------------------------------------------------------------ */

/**
 * Where the next sweep of a kind should start.
 *
 * Without this the cron re-read AniList's page 1 every day and the table could
 * never hold more than the first `pages * perPage` records. The cursor lives in
 * `entity_sync_state`; when that table has not been created yet (the SQL is
 * optional) the sweep starts at page 1, exactly as before.
 */
async function readCursor(kind: SyncKind): Promise<number> {
  try {
    const rows = (await sql`SELECT next_page FROM entity_sync_state WHERE kind = ${kind} LIMIT 1`) as {
      next_page: number
    }[]
    const page = Number(rows[0]?.next_page ?? 1)
    return Number.isFinite(page) && page >= 1 ? page : 1
  } catch {
    return 1
  }
}

async function writeCursor(kind: SyncKind, nextPage: number): Promise<void> {
  try {
    await sql`
      INSERT INTO entity_sync_state (kind, next_page, updated_at)
      VALUES (${kind}, ${nextPage}, now())
      ON CONFLICT (kind) DO UPDATE SET next_page = EXCLUDED.next_page, updated_at = now()
    `
  } catch {
    // No state table: the next run starts at page 1. Nothing breaks.
  }
}

/* ------------------------------------------------------------------ *
 * Sweep
 * ------------------------------------------------------------------ */

export type SyncCounts = { kind: SyncKind; fetched: number; inserted: number; updated: number; failed: number }
export type CoverCounts = { uploaded: number; failed: number; budget: number }

export type SyncOptions = {
  kinds?: SyncKind[]
  pages?: number
  perPage?: number
  startPage?: number
  dry?: boolean
  /** How many covers to upload in this run. 0 uploads none. */
  covers?: number
  deps?: AniListDeps
}

export type RemainingCounts = {
  /** Rows imported from AniList, whatever state they are in. */
  entities: number
  /** Rows still with no cover, among the types a cover exists for. */
  covers: number
  /**
   * Rows not refreshed in the last hour. This is the number to watch on a
   * backfill: run `mode=refresh` until it reaches zero, then let the daily cron
   * keep it there.
   */
  stale: number
}

export type SyncResult = {
  ok: boolean
  error?: string
  counts: SyncCounts[]
  records: number
  covers: CoverCounts
  cursor: Partial<Record<SyncKind, number>>
  remaining: RemainingCounts
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  return Math.min(Math.max(Math.trunc(value), min), max)
}

/** Where each collection's nodes sit inside a Page response. */
const PAGE_KEY: Record<Collection, string> = {
  anime: "media",
  manga: "media",
  character: "characters",
  staff: "staff",
  studios: "studios",
  genres: "GenreCollection",
}

/** The nodes of a Page response. A shape we do not recognise is a failure, not "no records". */
function nodesOf(collection: Collection, data: Record<string, unknown>): unknown[] | null {
  const page = (data as { Page?: Record<string, unknown> })?.Page
  if (!page) return null
  const nodes = page[PAGE_KEY[collection]]
  return Array.isArray(nodes) ? nodes : null
}

async function fetchPage(
  collection: Collection,
  page: number,
  perPage: number,
  deps: AniListDeps,
): Promise<{ ok: true; nodes: unknown[] } | { ok: false; message: string }> {
  const outcome = await fetchAniList(QUERIES[collection as Exclude<Collection, "genres">], { page, perPage }, deps)
  if (!outcome.ok) return { ok: false, message: outcome.message }
  const nodes = nodesOf(collection, outcome.data)
  if (!nodes) return { ok: false, message: `anilist_${collection}_shape_unexpected` }
  return { ok: true, nodes }
}

function recordsFor(kind: SyncKind, nodes: unknown[]): SyncRecord[] {
  const out: SyncRecord[] = []
  for (const node of nodes) {
    let record: SyncRecord | null = null
    if (kind === "anime" || kind === "manga") record = recordFromMedia(kind, node as MediaNode)
    else if (kind === "character") record = recordFromCharacter(node as CharacterNode)
    else if (kind === "staff") record = recordFromStaff(node as StaffNode)
    else if (kind === "studio" || kind === "company") record = recordFromStudio(node as StudioNode)
    if (record && record.type === kind) out.push(record)
  }
  return out
}

/** Counts the work left, so a cron loop knows when to stop. */
/**
 * Types AniList can give a cover for. A studio, company, topic or event has no
 * image in the source, so counting them as "covers outstanding" would leave a
 * permanent backlog that never clears, and the cron would look stuck forever.
 */
const COVER_TYPES = ["anime", "manga", "character", "person"]

export async function remainingWork(): Promise<RemainingCounts> {
  try {
    const rows = (await sql`
      SELECT
        (SELECT count(*)::int FROM entities
          WHERE anilist_id IS NOT NULL AND status <> 'merged') AS entities,
        (SELECT count(*)::int FROM entities
          WHERE anilist_id IS NOT NULL AND status <> 'merged'
            AND image_url IS NULL
            AND type = ANY(${COVER_TYPES}::text[])) AS covers,
        (SELECT count(*)::int FROM entities
          WHERE anilist_id IS NOT NULL AND status <> 'merged'
            AND updated_at < NOW() - INTERVAL '1 hour') AS stale
    `) as { entities: number; covers: number; stale: number }[]
    const row = rows[0]
    return {
      entities: Number(row?.entities ?? 0),
      covers: Number(row?.covers ?? 0),
      stale: Number(row?.stale ?? 0),
    }
  } catch {
    return { entities: 0, covers: 0, stale: 0 }
  }
}

/**
 * Walks AniList's popularity order, one page at a time, and writes what it
 * finds. `pages` is how far THIS run goes; the cursor makes the next run
 * continue deeper instead of re-reading page 1.
 */
export async function syncAniList(options: SyncOptions = {}): Promise<SyncResult> {
  const deps = options.deps ?? {}
  const dry = options.dry === true
  const requested = options.kinds?.length ? options.kinds : SYNC_KINDS
  const kinds = SWEEP_ORDER.filter((kind) => requested.includes(kind))
  const pages = clamp(options.pages ?? 1, 1, 10)
  const perPage = clamp(options.perPage ?? 50, 1, 50)
  let coverBudget = clamp(options.covers ?? COVER_BUDGET_DEFAULT, 0, COVER_BUDGET_MAX)

  const counts: SyncCounts[] = []
  const cursor: Partial<Record<SyncKind, number>> = {}
  const covers: CoverCounts = { uploaded: 0, failed: 0, budget: coverBudget }
  let records = 0

  // studio and company share one AniList collection: fetch it once per page.
  const pageCache = new Map<string, unknown[]>()

  const finish = async (result: { ok: boolean; error?: string }): Promise<SyncResult> => ({
    ...result,
    counts,
    records,
    covers,
    cursor,
    remaining: await remainingWork(),
  })

  const write = async (record: SyncRecord, tally: SyncCounts): Promise<void> => {
    const { outcome, imageUrl } = await upsertAniListRecord(record)
    tally[outcome] += 1
    if (outcome === "failed" || dry) return
    if (!imageUrl && record.coverUrl && coverBudget > 0 && isCloudinaryConfigured()) {
      coverBudget -= 1
      covers.budget = coverBudget
      if (await attachCover(record)) covers.uploaded += 1
      else covers.failed += 1
    }
  }

  for (const kind of kinds) {
    const tally: SyncCounts = { kind, fetched: 0, inserted: 0, updated: 0, failed: 0 }

    if (kind === "event") {
      tally.fetched = EVENT_SEED.length
      records += EVENT_SEED.length
      if (!dry) {
        for (const event of EVENT_SEED) {
          const outcome = await upsertSeedRecord(recordFromEvent(event))
          if (outcome === "inserted") tally.inserted += 1
          else if (outcome === "updated") tally.updated += 1
          else tally.failed += 1
        }
      }
      counts.push(tally)
      continue
    }

    if (kind === "topic") {
      const outcome = await fetchAniList("query { GenreCollection }", {}, deps)
      if (!outcome.ok) {
        counts.push(tally)
        return finish({ ok: false, error: `anilist_genres_failed: ${outcome.message}` })
      }
      const genres = Array.isArray(outcome.data.GenreCollection) ? (outcome.data.GenreCollection as string[]) : []
      tally.fetched = genres.length
      records += genres.length
      if (!dry) {
        for (const genre of genres) {
          const record = recordFromGenre(genre)
          if (!record) continue
          const written = await upsertSeedRecord(record)
          if (written === "inserted") tally.inserted += 1
          else if (written === "updated") tally.updated += 1
          else tally.failed += 1
        }
      }
      counts.push(tally)
      continue
    }

    const collection = COLLECTION_OF[kind] as Exclude<Collection, "genres">
    const startPage = options.startPage ? clamp(options.startPage, 1, ANILIST_PAGE_CAP) : await readCursor(kind)
    let nextPage = startPage

    for (let offset = 0; offset < pages; offset += 1) {
      const page = startPage + offset
      if (page * perPage > ANILIST_PAGE_CAP) {
        nextPage = 1
        break
      }
      const cacheKey = `${collection}:${page}:${perPage}`
      let nodes = pageCache.get(cacheKey)
      if (!nodes) {
        const fetched = await fetchPage(collection, page, perPage, deps)
        if (!fetched.ok) {
          counts.push(tally)
          return finish({ ok: false, error: `anilist_${kind}_page_${page}_failed: ${fetched.message}` })
        }
        nodes = fetched.nodes
        pageCache.set(cacheKey, nodes)
      }
      if (nodes.length === 0) {
        // Past the end of the collection: the next sweep starts over.
        nextPage = 1
        break
      }
      const batch = recordsFor(kind, nodes)
      tally.fetched += batch.length
      records += batch.length
      if (!dry) {
        for (const record of batch) await write(record, tally)
      }
      nextPage = page + 1
      if (nextPage * perPage > ANILIST_PAGE_CAP) nextPage = 1
      if (offset < pages - 1) await new Promise((resolve) => setTimeout(resolve, PAGE_DELAY_MS))
    }

    cursor[kind] = nextPage
    if (!dry) await writeCursor(kind, nextPage)
    counts.push(tally)
  }

  return finish({ ok: true })
}

/* ------------------------------------------------------------------ *
 * Refresh: fill the rows that are already there
 * ------------------------------------------------------------------ */

export type RefreshOptions = {
  /** How many entities to re-fetch in this run. */
  limit?: number
  dry?: boolean
  covers?: number
  deps?: AniListDeps
}

export type RefreshResult = {
  ok: boolean
  error?: string
  refreshed: number
  failed: number
  /** Ids AniList did not return, so `remaining` can be read correctly. */
  missing: number[]
  covers: CoverCounts
  remaining: RemainingCounts
}

type GroupKey = "anime" | "manga" | "character" | "staff" | "studios"

const GROUP_OF_TYPE: Record<string, GroupKey | undefined> = {
  anime: "anime",
  manga: "manga",
  character: "character",
  person: "staff",
  studio: "studios",
  company: "studios",
}

/**
 * Re-fetches existing rows by AniList id and fills in every column.
 *
 * This is the answer to "the rows are already there but empty": it works from
 * what is in the table, not from AniList's popularity order, so it reaches
 * everything a previous sweep imported however deep it was. Rows it touches get
 * a fresh `updated_at`, so running it repeatedly walks the whole table and then
 * starts again at the stalest row.
 */
export async function refreshEntities(options: RefreshOptions = {}): Promise<RefreshResult> {
  const deps = options.deps ?? {}
  const dry = options.dry === true
  const limit = clamp(options.limit ?? 100, 1, 200)
  let coverBudget = clamp(options.covers ?? COVER_BUDGET_DEFAULT, 0, COVER_BUDGET_MAX)
  const covers: CoverCounts = { uploaded: 0, failed: 0, budget: coverBudget }

  if (!(await entitiesAvailable())) {
    return {
      ok: false,
      error: "entity_tables_missing",
      refreshed: 0,
      failed: 0,
      missing: [],
      covers,
      remaining: { entities: 0, covers: 0, stale: 0 },
    }
  }

  const rows = (await sql`
    SELECT id, type, anilist_id
      FROM entities
     WHERE anilist_id IS NOT NULL AND status <> 'merged'
     ORDER BY (image_url IS NULL AND type = ANY(${COVER_TYPES}::text[])) DESC,
              updated_at ASC,
              id ASC
     LIMIT ${limit}::int
  `) as { id: number; type: string; anilist_id: number }[]

  const groups = new Map<GroupKey, { entityIds: number[]; anilistIds: number[] }>()
  for (const row of rows) {
    const group = GROUP_OF_TYPE[row.type]
    if (!group) continue
    const bucket = groups.get(group) ?? { entityIds: [], anilistIds: [] }
    bucket.entityIds.push(Number(row.id))
    bucket.anilistIds.push(Number(row.anilist_id))
    groups.set(group, bucket)
  }

  let refreshed = 0
  let failed = 0
  const missing: number[] = []

  for (const [group, bucket] of groups) {
    const known = new Set(bucket.anilistIds)
    for (let start = 0; start < bucket.anilistIds.length; start += ID_BATCH) {
      const chunk = bucket.anilistIds.slice(start, start + ID_BATCH)
      const outcome = await fetchAniList(BY_ID_QUERIES[group], { ids: chunk }, deps)
      if (!outcome.ok) {
        failed += chunk.length
        logOnce(`refresh ${group} failed: ${outcome.message}`)
        continue
      }
      const nodes = nodesOf(group, outcome.data) ?? []
      const found = new Set<number>()
      for (const node of nodes) {
        const record =
          group === "anime" || group === "manga"
            ? recordFromMedia(group, node as MediaNode)
            : group === "character"
              ? recordFromCharacter(node as CharacterNode)
              : group === "staff"
                ? recordFromStaff(node as StaffNode)
                : recordFromStudio(node as StudioNode)
        if (!record?.anilistId || !known.has(record.anilistId)) continue
        found.add(record.anilistId)
        if (dry) {
          refreshed += 1
          continue
        }
        const written = await upsertAniListRecord(record)
        if (written.outcome === "failed") {
          failed += 1
          continue
        }
        refreshed += 1
        if (!written.imageUrl && record.coverUrl && coverBudget > 0 && isCloudinaryConfigured()) {
          coverBudget -= 1
          covers.budget = coverBudget
          if (await attachCover(record)) covers.uploaded += 1
          else covers.failed += 1
        }
      }
      for (const id of chunk) {
        if (!found.has(id)) missing.push(id)
      }
    }
  }

  return {
    ok: true,
    refreshed,
    failed,
    missing: missing.slice(0, 20),
    covers,
    remaining: await remainingWork(),
  }
}

/* ------------------------------------------------------------------ *
 * Link: anime entities to the site's own series rows
 * ------------------------------------------------------------------ */

export type LinkResult = { ok: boolean; linked: number; remaining: number }

/**
 * Points anime (and manga) entities at the matching `series` row, so an entity
 * page can show what the site already knows: episodes, the schedule, the cover.
 *
 * Two passes. The first matches `series.anilist_id`, which is exact. The second
 * matches a normalised title, and only when exactly one series carries it, so a
 * guess can never attach the wrong show.
 */
export async function linkEntitiesToSeries(options: { dry?: boolean } = {}): Promise<LinkResult> {
  if (!(await entitiesAvailable())) return { ok: false, linked: 0, remaining: 0 }
  const dry = options.dry === true
  let linked = 0

  try {
    if (dry) {
      const rows = (await sql`
        SELECT count(*)::int AS n
          FROM entities e
          JOIN series s ON s.anilist_id = e.anilist_id
         WHERE e.site_series_id IS NULL AND e.anilist_id IS NOT NULL AND e.type IN ('anime','manga')
      `) as { n: number }[]
      linked += Number(rows[0]?.n ?? 0)
    } else {
      const rows = (await sql`
        UPDATE entities e
           SET site_series_id = s.id, updated_at = now()
          FROM series s
         WHERE e.site_series_id IS NULL
           AND e.anilist_id IS NOT NULL
           AND e.type IN ('anime','manga')
           AND s.anilist_id = e.anilist_id
        RETURNING e.id
      `) as { id: number }[]
      linked += rows.length
    }
  } catch (error) {
    logOnce(`link by anilist id failed: ${errorMessage(error)}`)
  }

  try {
    const byTitle = sql`
      SELECT count(*)::int AS n
        FROM entities e
        JOIN series s
          ON regexp_replace(lower(s.title), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(e.name), '[^a-z0-9]+', '', 'g')
       WHERE e.site_series_id IS NULL
         AND e.type = 'anime'
         AND regexp_replace(lower(e.name), '[^a-z0-9]+', '', 'g') <> ''
         AND (SELECT count(*) FROM series s2
               WHERE regexp_replace(lower(s2.title), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(e.name), '[^a-z0-9]+', '', 'g')) = 1
    `
    if (dry) {
      const rows = (await byTitle) as { n: number }[]
      linked += Number(rows[0]?.n ?? 0)
    } else {
      const rows = (await sql`
        UPDATE entities e
           SET site_series_id = s.id, updated_at = now()
          FROM series s
         WHERE e.site_series_id IS NULL
           AND e.type = 'anime'
           AND regexp_replace(lower(e.name), '[^a-z0-9]+', '', 'g') <> ''
           AND regexp_replace(lower(s.title), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(e.name), '[^a-z0-9]+', '', 'g')
           AND (SELECT count(*) FROM series s2
                 WHERE regexp_replace(lower(s2.title), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(e.name), '[^a-z0-9]+', '', 'g')) = 1
        RETURNING e.id
      `) as { id: number }[]
      linked += rows.length
    }
  } catch (error) {
    logOnce(`link by title failed: ${errorMessage(error)}`)
  }

  let remaining = 0
  try {
    const rows = (await sql`
      SELECT count(*)::int AS n FROM entities
       WHERE type IN ('anime','manga') AND site_series_id IS NULL AND status <> 'merged'
    `) as { n: number }[]
    remaining = Number(rows[0]?.n ?? 0)
  } catch {
    remaining = 0
  }

  return { ok: true, linked, remaining }
}
