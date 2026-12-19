/**
 * AniList search, for the admin entity importer and the contributor picker.
 *
 * Rules this file keeps, and why:
 *
 * - Every request goes through the shared safe fetcher (lib/net/safe-fetch.ts).
 *   No bare `fetch` to a remote host anywhere in the entity code.
 * - POST, not GET. AniList answers a GET with 404 "Use POST request to access
 *   graphql subdomain", so the query travels as a JSON body. That is also why
 *   the safe fetcher grew an optional request body.
 * - A result is cached in `entity_anilist_cache` for 24 hours, so ten writers
 *   searching "One Piece" cost AniList one request.
 * - A local throttle runs in front of the API. When it refuses, the caller gets
 *   `busy: true` and the UI says "AniList is busy, try again". It NEVER returns
 *   an empty list to mean "throttled": an empty list means "no matches".
 * - A 429 honours `Retry-After` for ONE retry, then reports busy.
 * - Failures are logged once per distinct message, not once per keystroke.
 * - Reader pages never call this module. It is only reachable from the studio
 *   and the admin screens, both server-side.
 */
import { sql } from "@/lib/db"
import { safeFetch, SafeFetchError, type DnsResolver, type SafeFetchTransport } from "@/lib/net/safe-fetch"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"

const ENDPOINT = "https://graphql.anilist.co"
const CACHE_TTL_MS = 24 * 60 * 60 * 1000

export type AniListKind = "anime" | "manga" | "character" | "staff" | "studio"

export type AniListResult = {
  anilistId: number
  kind: AniListKind
  title: string
  nativeTitle: string | null
  englishTitle: string | null
  synonyms: string[]
  coverImage: string | null
  year: number | null
  format: string | null
  description: string | null
  facts: Record<string, unknown>
}

export type AniListOutcome =
  | { ok: true; results: AniListResult[]; cached: boolean }
  | { ok: false; busy: true; message: string }
  | { ok: false; busy: false; message: string }

/** 60 requests a minute: comfortably inside AniList's 90, and shared by all callers. */
const throttle = createRateLimiter({ limit: 60, windowMs: 60_000 })

/** One log line per distinct failure, so a broken API does not flood the log. */
const logged = new Set<string>()
function logOnce(message: string, detail?: unknown) {
  if (logged.has(message)) return
  logged.add(message)
  console.warn(`[anilist] ${message}`, detail ?? "")
}

export function resetAniListThrottle(): void {
  throttle.reset()
  logged.clear()
}

const QUERIES: Record<AniListKind, string> = {
  anime: `query ($search: String) {
    Page(perPage: 10) {
      media(search: $search, type: ANIME, sort: SEARCH_MATCH) {
        id title { romaji english native } synonyms coverImage { extraLarge } startDate { year }
        format episodes seasonYear status description(asHtml: false)
        studios(isMain: true) { nodes { name } }
        genres
      }
    }
  }`,
  manga: `query ($search: String) {
    Page(perPage: 10) {
      media(search: $search, type: MANGA, sort: SEARCH_MATCH) {
        id title { romaji english native } synonyms coverImage { extraLarge } startDate { year }
        format chapters volumes status description(asHtml: false)
        staff(perPage: 2) { nodes { name { full } } }
        genres
      }
    }
  }`,
  character: `query ($search: String) {
    Page(perPage: 10) {
      characters(search: $search) {
        id name { full native alternative } image { large } description(asHtml: false)
      }
    }
  }`,
  staff: `query ($search: String) {
    Page(perPage: 10) {
      staff(search: $search) {
        id name { full native alternative } image { large } description(asHtml: false)
        primaryOccupations
      }
    }
  }`,
  studio: `query ($search: String) {
    Page(perPage: 10) {
      studios(search: $search) {
        id name isAnimationStudio
      }
    }
  }`,
}

function cacheKey(kind: AniListKind, query: string): string {
  return `${kind}:${query.trim().toLowerCase().slice(0, 80)}`
}

async function readCache(key: string): Promise<AniListResult[] | null> {
  try {
    const rows = (await sql`
      SELECT payload FROM entity_anilist_cache
       WHERE cache_key = ${key} AND created_at > now() - interval '24 hours'
       LIMIT 1
    `) as { payload: unknown }[]
    if (!rows[0]) return null
    const payload = rows[0].payload
    return Array.isArray(payload) ? (payload as AniListResult[]) : null
  } catch {
    // No cache table yet: search still works, it is just not cached.
    return null
  }
}

async function writeCache(key: string, results: AniListResult[]): Promise<void> {
  try {
    await sql`
      INSERT INTO entity_anilist_cache (cache_key, payload, created_at)
      VALUES (${key}, ${JSON.stringify(results)}::jsonb, now())
      ON CONFLICT (cache_key) DO UPDATE SET payload = EXCLUDED.payload, created_at = now()
    `
    // Opportunistic cleanup of anything older than a week.
    await sql`DELETE FROM entity_anilist_cache WHERE created_at < now() - interval '7 days'`
  } catch {
    // Not fatal.
  }
}

function cleanText(value: unknown, max = 2000): string | null {
  if (typeof value !== "string") return null
  // AniList descriptions carry light HTML. We store plain text and never copy
  // the description into a summary verbatim; a human writes the summary.
  const text = value
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+\n/g, "\n")
    .trim()
  return text ? text.slice(0, max) : null
}

function mapAnimeOrManga(kind: "anime" | "manga", node: Record<string, unknown>): AniListResult {
  const title = (node.title ?? {}) as Record<string, unknown>
  const facts: Record<string, unknown> = {}
  if (typeof node.format === "string") facts.format = node.format.replace(/_/g, " ")
  if (kind === "anime" && typeof node.episodes === "number") facts.episodes = node.episodes
  if (kind === "manga" && typeof node.chapters === "number") facts.chapters = node.chapters
  if (kind === "manga" && typeof node.volumes === "number") facts.volumes = node.volumes
  if (typeof node.status === "string") facts.status = node.status.replace(/_/g, " ").toLowerCase()
  const seasonYear = (node.startDate as Record<string, unknown> | null)?.year ?? node.seasonYear
  if (typeof seasonYear === "number") facts.year = seasonYear
  const studios = (node.studios as { nodes?: { name?: string }[] } | null)?.nodes ?? []
  const studioNames = studios.map((studio) => studio.name).filter((name): name is string => Boolean(name))
  if (kind === "anime" && studioNames.length) facts.studios = studioNames
  if (Array.isArray(node.genres)) facts.genres = (node.genres as string[]).slice(0, 8)

  return {
    anilistId: Number(node.id),
    kind,
    title: String(title.romaji ?? title.english ?? title.native ?? "Untitled"),
    nativeTitle: cleanText(title.native, 200),
    englishTitle: cleanText(title.english, 200),
    synonyms: Array.isArray(node.synonyms) ? (node.synonyms as string[]).slice(0, 6) : [],
    coverImage: ((node.coverImage as Record<string, unknown> | null)?.extraLarge as string | undefined) ?? null,
    year: typeof seasonYear === "number" ? seasonYear : null,
    format: typeof node.format === "string" ? node.format.replace(/_/g, " ") : null,
    description: cleanText(node.description, 1200),
    facts,
  }
}

function mapPerson(kind: "character" | "staff", node: Record<string, unknown>): AniListResult {
  const name = (node.name ?? {}) as Record<string, unknown>
  const alternatives = Array.isArray(name.alternative) ? (name.alternative as string[]).filter(Boolean) : []
  const facts: Record<string, unknown> = {}
  if (kind === "staff" && Array.isArray(node.primaryOccupations)) {
    const roles = (node.primaryOccupations as string[]).filter(Boolean)
    if (roles.length) facts.role = roles.slice(0, 3).join(", ")
  }
  return {
    anilistId: Number(node.id),
    kind,
    title: String(name.full ?? alternatives[0] ?? "Unknown"),
    nativeTitle: cleanText(name.native, 200),
    englishTitle: null,
    synonyms: alternatives.slice(0, 6),
    coverImage: ((node.image as Record<string, unknown> | null)?.large as string | undefined) ?? null,
    year: null,
    format: null,
    description: cleanText(node.description, 1200),
    facts,
  }
}

function mapStudio(node: Record<string, unknown>): AniListResult {
  return {
    anilistId: Number(node.id),
    kind: "studio",
    title: String(node.name ?? "Unknown studio"),
    nativeTitle: null,
    englishTitle: null,
    synonyms: [],
    coverImage: null,
    year: null,
    format: node.isAnimationStudio ? "Animation studio" : "Studio",
    description: null,
    facts: node.isAnimationStudio ? { type: "animation studio" } : {},
  }
}

function parseResults(kind: AniListKind, body: unknown): AniListResult[] {
  const page = (body as { data?: { Page?: Record<string, unknown> } })?.data?.Page
  if (!page) return []
  if (kind === "anime" || kind === "manga") {
    const media = Array.isArray(page.media) ? (page.media as Record<string, unknown>[]) : []
    return media.map((node) => mapAnimeOrManga(kind, node))
  }
  if (kind === "character") {
    const items = Array.isArray(page.characters) ? (page.characters as Record<string, unknown>[]) : []
    return items.map((node) => mapPerson("character", node))
  }
  if (kind === "staff") {
    const items = Array.isArray(page.staff) ? (page.staff as Record<string, unknown>[]) : []
    return items.map((node) => mapPerson("staff", node))
  }
  const items = Array.isArray(page.studios) ? (page.studios as Record<string, unknown>[]) : []
  return items.map(mapStudio)
}

/**
 * Searches AniList. Returns busy/error explicitly; never an empty list for a
 * failure.
 */
export async function searchAniList(
  kind: AniListKind,
  query: string,
  deps: { now?: Date; skipCache?: boolean; transport?: SafeFetchTransport; resolver?: Parameters<typeof safeFetch>[1] extends { resolver?: infer R } ? R : never } = {},
): Promise<AniListOutcome> {
  const q = query.trim()
  if (q.length < 2) return { ok: true, results: [], cached: false }

  const key = cacheKey(kind, q)
  if (!deps.skipCache) {
    const cached = await readCache(key)
    if (cached) return { ok: true, results: cached, cached: true }
  }

  const now = deps.now ?? new Date()
  if (!throttle.attempt("anilist", now)) {
    logOnce("local throttle blocked a search")
    return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
  }

  const payload = JSON.stringify({ query: QUERIES[kind], variables: { search: q } })

  const attempt = async (retry: boolean): Promise<AniListOutcome> => {
    try {
      const response = await safeFetch(ENDPOINT, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: payload,
        timeoutMs: 8000,
        maxBytes: 512 * 1024,
        readBody: true,
        transport: deps.transport,
        resolver: deps.resolver,
      })
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after") ?? "0")
        if (!retry && retryAfter > 0 && retryAfter <= 5) {
          await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000))
          return attempt(true)
        }
        logOnce("rate limited by AniList (429)")
        return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
      }
      if (response.status >= 500) {
        logOnce(`AniList returned ${response.status}`)
        return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
      }
      if (response.status !== 200) {
        logOnce(`AniList returned ${response.status}`)
        return { ok: false, busy: false, message: "AniList refused the search." }
      }
      const text = Buffer.from(response.body).toString("utf8")
      let body: unknown
      try {
        body = JSON.parse(text)
      } catch {
        logOnce("AniList returned something that is not JSON")
        return { ok: false, busy: false, message: "AniList sent an unreadable answer." }
      }
      const results = parseResults(kind, body)
      await writeCache(key, results)
      return { ok: true, results, cached: false }
    } catch (error) {
      const message = error instanceof SafeFetchError ? `safe fetch refused: ${error.code}` : "network error"
      logOnce(`AniList request failed: ${message}`, error)
      return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
    }
  }

  return attempt(false)
}

/**
 * One raw AniList request, for the bulk sync and the refresh pass.
 *
 * Same rules as `searchAniList`: the shared throttle, the shared safe fetcher,
 * and one retry that honours `Retry-After`. It is GET with the query in the URL
 * because the safe fetcher never sends a body, and AniList accepts queries that
 * way. Nothing is cached here: the caller decides what to keep.
 */
export type AniListRawOutcome =
  | { ok: true; data: Record<string, unknown> }
  | { ok: false; busy: boolean; message: string }

export async function fetchAniList(
  query: string,
  variables: Record<string, unknown> = {},
  deps: { transport?: SafeFetchTransport; resolver?: DnsResolver; now?: Date; timeoutMs?: number } = {},
): Promise<AniListRawOutcome> {
  const now = deps.now ?? new Date()
  if (!throttle.attempt("anilist", now)) {
    logOnce("local throttle blocked a bulk request")
    return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
  }

  const payload = JSON.stringify({ query, variables })

  const attempt = async (retry: boolean): Promise<AniListRawOutcome> => {
    try {
      const response = await safeFetch(ENDPOINT, {
        method: "POST",
        headers: { accept: "application/json", "content-type": "application/json" },
        body: payload,
        timeoutMs: deps.timeoutMs ?? 20_000,
        maxBytes: 2 * 1024 * 1024,
        readBody: true,
        transport: deps.transport,
        resolver: deps.resolver,
      })
      if (response.status === 429) {
        const retryAfter = Number(response.headers.get("retry-after") ?? "0")
        if (!retry && retryAfter > 0 && retryAfter <= 5) {
          await new Promise((resolve) => setTimeout(resolve, retryAfter * 1000))
          return attempt(true)
        }
        logOnce("rate limited by AniList (429) during a bulk request")
        return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
      }
      if (response.status >= 500) {
        logOnce(`AniList returned ${response.status} during a bulk request`)
        return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
      }
      if (response.status !== 200) {
        logOnce(`AniList returned ${response.status} during a bulk request`)
        return { ok: false, busy: false, message: "AniList refused the request." }
      }
      let body: unknown
      try {
        body = JSON.parse(Buffer.from(response.body).toString("utf8"))
      } catch {
        logOnce("AniList sent something that is not JSON")
        return { ok: false, busy: false, message: "AniList sent an unreadable answer." }
      }
      const data = (body as { data?: Record<string, unknown> })?.data
      if (!data || typeof data !== "object") {
        // AniList answers 200 with `errors` for a bad query. Treat it as a hard
        // failure, never as "no records", so a sweep cannot quietly import zero.
        const errors = (body as { errors?: { message?: string }[] })?.errors
        logOnce(`AniList rejected the query: ${errors?.[0]?.message ?? "no data"}`)
        return { ok: false, busy: false, message: "AniList rejected the query." }
      }
      return { ok: true, data }
    } catch (error) {
      const message = error instanceof SafeFetchError ? `safe fetch refused: ${error.code}` : "network error"
      logOnce(`AniList bulk request failed: ${message}`, error)
      return { ok: false, busy: true, message: "AniList is busy, try again in a minute." }
    }
  }

  return attempt(false)
}
