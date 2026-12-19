import { NextRequest, NextResponse } from "next/server"
import {
  SYNC_KINDS,
  linkEntitiesToSeries,
  refreshEntities,
  syncAniList,
  type SyncKind,
} from "@/lib/entities/anilist-sync"
import { bustEntityNameCache, entitiesAvailable } from "@/lib/entities/queries"

/**
 * Fills `entities` from AniList's public GraphQL API.
 *
 *   GET /api/cron/entities-sync?pages=2&per_page=50
 *   GET /api/cron/entities-sync?mode=refresh&limit=100
 *   GET /api/cron/entities-sync?mode=link
 *   Authorization: Bearer $CRON_SECRET
 *
 * Three modes, because they answer three different questions:
 *
 *   sweep (default)  walk the popularity order and import what is new. `pages`
 *                    is how far this run goes; the cursor makes the next run
 *                    continue deeper rather than re-reading page 1.
 *   refresh          re-fetch the rows already in the table, by id, and fill in
 *                    every column. This is what fills a table that was imported
 *                    before the sync asked AniList for the full record.
 *   link             point anime entities at the matching `series` row.
 *
 * Common parameters: `kinds=anime,manga,character,staff,studio,company,topic,event`,
 * `start_page` (ignore the cursor), `covers` (how many covers to upload this
 * run, 0-40), `dry=1` (fetch and report, write nothing).
 *
 * Pages are 800ms apart to stay inside AniList's rate limit, so keep `pages`
 * small and run the route more often rather than one long sweep.
 */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

const MODES = ["sweep", "refresh", "link"] as const
type Mode = (typeof MODES)[number]

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  return request.headers.get("authorization") === `Bearer ${secret}`
}

function intParam(params: URLSearchParams, key: string): number | undefined {
  const raw = params.get(key)
  if (raw === null || raw.trim() === "") return undefined
  const value = Number.parseInt(raw, 10)
  return Number.isFinite(value) ? value : undefined
}

async function handle(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!(await entitiesAvailable())) {
    return NextResponse.json(
      { error: "entity_tables_missing", hint: "Run docs/sql/entities-53.sql first." },
      { status: 503 },
    )
  }

  const params = request.nextUrl.searchParams
  const requestedMode = (params.get("mode") ?? "sweep").trim().toLowerCase()
  const mode: Mode = (MODES as readonly string[]).includes(requestedMode) ? (requestedMode as Mode) : "sweep"
  const dry = params.get("dry") === "1"
  const covers = intParam(params, "covers")

  if (mode === "link") {
    const result = await linkEntitiesToSeries({ dry })
    if (result.ok && !dry) bustEntityNameCache()
    return NextResponse.json({ mode, dry, ...result }, { status: result.ok ? 200 : 503 })
  }

  if (mode === "refresh") {
    const result = await refreshEntities({
      limit: intParam(params, "limit"),
      covers,
      dry,
    })
    if (result.ok && !dry) bustEntityNameCache()
    return NextResponse.json({ mode, dry, ...result }, { status: result.ok ? 200 : 503 })
  }

  const requestedKinds = (params.get("kinds") ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value): value is SyncKind => (SYNC_KINDS as string[]).includes(value))

  const result = await syncAniList({
    kinds: requestedKinds.length ? requestedKinds : undefined,
    pages: intParam(params, "pages"),
    perPage: intParam(params, "per_page"),
    startPage: intParam(params, "start_page"),
    covers,
    dry,
  })

  // A sweep changes which names exist, and the linker reads a cached list.
  if (result.ok && !dry) bustEntityNameCache()

  return NextResponse.json({ mode, dry, ...result }, { status: result.ok ? 200 : 502 })
}

export async function GET(request: NextRequest) {
  return handle(request)
}

export async function POST(request: NextRequest) {
  return handle(request)
}
