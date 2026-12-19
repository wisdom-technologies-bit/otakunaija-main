import { NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { entitiesAvailable, listEntityNamesForMatching, rewriteMentions } from "@/lib/entities/queries"
import { detectMentions } from "@/lib/entities/detect"

/**
 * Backfills `entity_mentions` for articles published before the news pipeline
 * wrote them.
 *
 * Safe to run repeatedly: it only looks at posts that have no mention rows yet,
 * so a second run after the first picks up where it stopped. Point a cron at it
 * with a small `limit` until `remaining` reaches 0, then leave it off.
 *
 *   GET /api/cron/entity-mentions?limit=25
 *   Authorization: Bearer $CRON_SECRET
 *
 * `dry=1` reports what it would do without writing.
 */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

const DEFAULT_LIMIT = 25
const MAX_LIMIT = 100

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  return request.headers.get("authorization") === `Bearer ${secret}`
}

type CandidateRow = { id: number; title: string; content: string }

async function missingMentionCount(): Promise<number> {
  const rows = (await sql`
    SELECT count(*)::int AS remaining
      FROM posts p
     WHERE p.archived_at IS NULL
       AND p.published_at <= NOW()
       AND NOT EXISTS (
         SELECT 1 FROM entity_mentions m
          WHERE m.source_type = 'post' AND m.source_id = p.id
       )
  `) as { remaining: number }[]
  return Number(rows[0]?.remaining ?? 0)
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
  const dry = params.get("dry") === "1"
  const requested = Number.parseInt(params.get("limit") ?? "", 10)
  const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), MAX_LIMIT) : DEFAULT_LIMIT

  const entities = await listEntityNamesForMatching(800)
  if (entities.length === 0) {
    return NextResponse.json({ scanned: 0, written: 0, mentions: 0, remaining: 0, dry, note: "no_entities" })
  }

  const candidates = (await sql`
    SELECT p.id, p.title, p.content
      FROM posts p
     WHERE p.archived_at IS NULL
       AND p.published_at <= NOW()
       AND NOT EXISTS (
         SELECT 1 FROM entity_mentions m
          WHERE m.source_type = 'post' AND m.source_id = p.id
       )
     ORDER BY p.published_at DESC
     LIMIT ${limit}::int
  `) as CandidateRow[]

  let written = 0
  let mentions = 0
  const skipped: number[] = []

  for (const row of candidates) {
    const found = detectMentions(`${row.title}\n\n${row.content}`, entities)
    if (found.length === 0) {
      skipped.push(row.id)
      continue
    }
    if (dry) {
      written += 1
      mentions += found.length
      continue
    }
    if (await rewriteMentions("post", row.id, found)) {
      written += 1
      mentions += found.length
    }
  }

  return NextResponse.json({
    scanned: candidates.length,
    written,
    mentions,
    // Posts with no entity in their text stay uncounted forever; report them so
    // a cron loop is not left waiting on a number that never falls.
    without_matches: skipped.length,
    remaining: await missingMentionCount(),
    dry,
  })
}

export async function GET(request: NextRequest) {
  return handle(request)
}

export async function POST(request: NextRequest) {
  return handle(request)
}
