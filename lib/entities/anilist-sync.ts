import { sql } from "@/lib/db"
import { slugifyEntity } from "./queries"

/**
 * Bulk sync of popular AniList records into the local `entities` table.
 *
 * The entity linker and the topic pages read this table, never AniList, so this
 * is the job that fills it. It is deliberately separate from
 * `importFromAniList`, which is the admin's one-at-a-time import: that path
 * uploads a cover and refuses duplicates, which is right for a person choosing
 * a title and wrong for a sweep of a few hundred.
 *
 * Idempotent: the conflict target is (type, anilist_id), so a second run
 * refreshes names, aliases and facts instead of creating a duplicate.
 */

const ENDPOINT = "https://graphql.anilist.co"
const REQUEST_TIMEOUT_MS = 20_000
/** AniList allows about 90 requests a minute; one page every 800ms is polite. */
const PAGE_DELAY_MS = 800

export type SyncKind = "anime" | "manga" | "staff" | "studio"

export const SYNC_KINDS: SyncKind[] = ["anime", "manga", "staff", "studio"]

const QUERIES: Record<SyncKind, string> = {
  anime: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      media(type: ANIME, sort: POPULARITY_DESC) {
        id
        title { romaji english native }
        synonyms
        format
        seasonYear
      }
    }
  }`,
  manga: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      media(type: MANGA, sort: POPULARITY_DESC) {
        id
        title { romaji english native }
        synonyms
        format
        seasonYear
      }
    }
  }`,
  staff: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      staff(sort: FAVOURITES_DESC) {
        id
        name { full native }
      }
    }
  }`,
  studio: `query ($page: Int, $perPage: Int) {
    Page(page: $page, perPage: $perPage) {
      studios(sort: FAVOURITES_DESC) {
        id
        name
      }
    }
  }`,
}

const KIND_TO_TYPE: Record<SyncKind, string> = {
  anime: "anime",
  manga: "manga",
  staff: "person",
  studio: "studio",
}

type AniListTitle = { romaji?: string | null; english?: string | null; native?: string | null }
type MediaNode = {
  id: number
  title?: AniListTitle | null
  synonyms?: string[] | null
  format?: string | null
  seasonYear?: number | null
}
type StaffNode = { id: number; name?: { full?: string | null; native?: string | null } | null }
type StudioNode = { id: number; name?: string | null }

export type SyncRecord = {
  anilistId: number
  name: string
  nativeName: string | null
  aliases: string[]
  facts: Record<string, string | number>
}

export type SyncCounts = { kind: SyncKind; fetched: number; inserted: number; updated: number; failed: number }

function unique(values: (string | null | undefined)[], exclude: string): string[] {
  const seen = new Set<string>([exclude.trim().toLowerCase()])
  const out: string[] = []
  for (const value of values) {
    const clean = (value ?? "").trim()
    if (!clean) continue
    const key = clean.toLowerCase()
    if (seen.has(key)) continue
    seen.add(key)
    out.push(clean)
    if (out.length === 10) break // the table caps aliases at 10
  }
  return out
}

export function recordFromNode(kind: SyncKind, node: MediaNode | StaffNode | StudioNode): SyncRecord | null {
  if (kind === "anime" || kind === "manga") {
    const media = node as MediaNode
    const name = (media.title?.english || media.title?.romaji || media.title?.native || "").trim()
    if (!name) return null
    const facts: Record<string, string | number> = {}
    if (media.format) facts.format = media.format
    if (media.seasonYear) facts.year = media.seasonYear
    return {
      anilistId: media.id,
      name,
      nativeName: media.title?.native?.trim() || null,
      aliases: unique([media.title?.romaji, media.title?.english, ...(media.synonyms ?? [])], name),
      facts,
    }
  }
  if (kind === "staff") {
    const staff = node as StaffNode
    const name = (staff.name?.full ?? "").trim()
    if (!name) return null
    return { anilistId: staff.id, name, nativeName: staff.name?.native?.trim() || null, aliases: [], facts: {} }
  }
  const studio = node as StudioNode
  const name = (studio.name ?? "").trim()
  if (!name) return null
  return { anilistId: studio.id, name, nativeName: null, aliases: [], facts: {} }
}

async function fetchPage(kind: SyncKind, page: number, perPage: number): Promise<unknown[] | null> {
  const response = await fetch(ENDPOINT, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json" },
    body: JSON.stringify({ query: QUERIES[kind], variables: { page, perPage } }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  })
  if (!response.ok) return null
  const payload = (await response.json()) as {
    data?: { Page?: { media?: unknown[]; staff?: unknown[]; studios?: unknown[] } }
  }
  const pageData = payload.data?.Page
  if (!pageData) return null
  if (kind === "anime" || kind === "manga") return pageData.media ?? []
  if (kind === "staff") return pageData.staff ?? []
  return pageData.studios ?? []
}

async function upsertEntity(kind: SyncKind, record: SyncRecord): Promise<"inserted" | "updated" | "failed"> {
  const type = KIND_TO_TYPE[kind]
  const baseSlug = slugifyEntity(record.name)
  const aliases = JSON.stringify(record.aliases)
  const facts = JSON.stringify(record.facts)

  const attempt = async (slug: string) => {
    const rows = (await sql`
      INSERT INTO entities (type, slug, name, native_name, aliases, facts, anilist_id, status, created_by_type, created_by)
      VALUES (
        ${type}, ${slug}, ${record.name}, ${record.nativeName},
        ARRAY(SELECT jsonb_array_elements_text(${aliases}::jsonb)),
        ${facts}::jsonb, ${record.anilistId}, 'active', 'admin', 'anilist-sync'
      )
      ON CONFLICT (type, anilist_id) WHERE anilist_id IS NOT NULL
      DO UPDATE SET
        name = EXCLUDED.name,
        native_name = EXCLUDED.native_name,
        aliases = EXCLUDED.aliases,
        facts = EXCLUDED.facts,
        updated_at = NOW()
      RETURNING (xmax = 0) AS inserted
    `) as { inserted: boolean }[]
    return rows[0]?.inserted
  }

  try {
    const inserted = await attempt(baseSlug)
    return inserted ? "inserted" : "updated"
  } catch {
    // Another entity already owns this slug (a different AniList id for the
    // same name). Retry once with the id appended so the URL stays readable.
    try {
      const inserted = await attempt(`${baseSlug}-${record.anilistId}`)
      return inserted ? "inserted" : "updated"
    } catch {
      return "failed"
    }
  }
}

export type SyncOptions = { kinds?: SyncKind[]; pages?: number; perPage?: number; dry?: boolean }

export type SyncResult = { ok: boolean; error?: string; counts: SyncCounts[]; records: number }

export async function syncAniList(options: SyncOptions = {}): Promise<SyncResult> {
  const kinds = options.kinds?.length ? options.kinds : SYNC_KINDS
  const pages = Math.min(Math.max(options.pages ?? 1, 1), 10)
  const perPage = Math.min(Math.max(options.perPage ?? 50, 1), 50)
  const counts: SyncCounts[] = []
  let total = 0

  for (const kind of kinds) {
    const tally: SyncCounts = { kind, fetched: 0, inserted: 0, updated: 0, failed: 0 }
    for (let page = 1; page <= pages; page += 1) {
      const nodes = await fetchPage(kind, page, perPage)
      if (!nodes) {
        counts.push(tally)
        return { ok: false, error: `anilist_${kind}_page_${page}_failed`, counts, records: total }
      }
      for (const node of nodes) {
        const record = recordFromNode(kind, node as MediaNode | StaffNode | StudioNode)
        if (!record) continue
        tally.fetched += 1
        if (options.dry) continue
        const outcome = await upsertEntity(kind, record)
        if (outcome === "inserted") tally.inserted += 1
        else if (outcome === "updated") tally.updated += 1
        else tally.failed += 1
      }
      total += tally.fetched
      if (page < pages) await new Promise((resolve) => setTimeout(resolve, PAGE_DELAY_MS))
    }
    counts.push(tally)
  }

  return { ok: true, counts, records: total }
}
