import { NextRequest, NextResponse } from "next/server"
import { SYNC_KINDS, syncAniList, type SyncKind } from "@/lib/entities/anilist-sync"
import { bustEntityNameCache, entitiesAvailable } from "@/lib/entities/queries"

/**
 * Fills `entities` from AniList's public GraphQL API.
 *
 *   GET /api/cron/entities-sync?pages=2&per_page=50
 *   Authorization: Bearer $CRON_SECRET
 *
 * `kinds=anime,manga,staff,studio` narrows the sweep, `dry=1` fetches without
 * writing. Each page is 50 records and pages are spaced 800ms apart to stay
 * inside AniList's rate limit, so keep `pages` small and run it more often
 * rather than one long sweep.
 */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  return request.headers.get("authorization") === `Bearer ${secret}`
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
  const requestedKinds = (params.get("kinds") ?? "")
    .split(",")
    .map((value) => value.trim().toLowerCase())
    .filter((value): value is SyncKind => (SYNC_KINDS as string[]).includes(value))

  const pages = Number.parseInt(params.get("pages") ?? "", 10)
  const perPage = Number.parseInt(params.get("per_page") ?? "", 10)

  const result = await syncAniList({
    kinds: requestedKinds.length ? requestedKinds : undefined,
    pages: Number.isFinite(pages) ? pages : 1,
    perPage: Number.isFinite(perPage) ? perPage : 50,
    dry: params.get("dry") === "1",
  })

  // A sweep changes which names exist, and the linker reads a cached list.
  if (result.ok && !params.get("dry")) bustEntityNameCache()

  return NextResponse.json(result, { status: result.ok ? 200 : 502 })
}

export async function GET(request: NextRequest) {
  return handle(request)
}

export async function POST(request: NextRequest) {
  return handle(request)
}
