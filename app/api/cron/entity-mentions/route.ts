import { NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { entitiesAvailable, listEntityNamesForMatching, rewriteMentions } from "@/lib/entities/queries"
import { detectMentions } from "@/lib/entities/detect"
import { readSyncCursor, writeSyncCursor } from "@/lib/entities/sync-state"

/**
 * Backfills `entity_mentions` for articles published before the news pipeline
 * wrote them.
 *
 * It walks forward, not in place. Each run takes the next `limit` posts after a
 * cursor it keeps in `entity_sync_state`, so a post whose text names no entity
 * is scanned once and then left behind instead of coming back at the front of
 * every batch. Without that, the posts with no matches pile up, the window
 * never moves, and `remaining` stops falling while the job keeps running.
 *
 *   GET /api/cron/entity-mentions?limit=100
 *   Authorization: Bearer $CRON_SECRET
 *
 * `dry=1` reports what it would do without writing. `after=<id>` starts
 * somewhere else; `restart=1` starts from the beginning. When a walk reaches
 * the end it wraps, so the next run picks up posts that gained an entity since.
 *
 * `remaining` is how many posts still have no mention rows at all. It includes
 * posts that genuinely name nothing we know, so it is a measure of the corpus,
 * not of the job: watch `wrapped` for "the walk is done".
 */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

const DEFAULT_LIMIT = 25
/** The walk's place in the posts table, in entity_sync_state. */
const MENTIONS_CURSOR = "mentions:post"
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
  const requestedAfter = Number.parseInt(params.get("after") ?? "", 10)
  const restart = params.get("restart") === "1"
  const after = restart
    ? 0
    : Number.isFinite(requestedAfter) && requestedAfter >= 0
      ? requestedAfter
      : await readSyncCursor(MENTIONS_CURSOR)

  const entities = await listEntityNamesForMatching()
  if (entities.length === 0) {
    return NextResponse.json({ scanned: 0, written: 0, mentions: 0, remaining: 0, dry, note: "no_entities" })
  }

  const candidates = (await sql`
    SELECT p.id, p.title, p.content
      FROM posts p
     WHERE p.archived_at IS NULL
       AND p.published_at <= NOW()
       AND p.id > ${after}::bigint
       AND NOT EXISTS (
         SELECT 1 FROM entity_mentions m
          WHERE m.source_type = 'post' AND m.source_id = p.id
       )
     ORDER BY p.id ASC
     LIMIT ${limit}::int
  `) as CandidateRow[]

  // A short page means the walk reached the end of the table: wrap, so the next
  // run starts over and can pick up posts that mention an entity added since.
  const wrapped = candidates.length < limit
  const nextAfter = wrapped ? 0 : Number(candidates[candidates.length - 1]?.id ?? 0)
  // Written even when the page is empty: that is the wrap, and leaving the
  // cursor where it was would pin every later run to the end of the table.
  if (!dry) await writeSyncCursor(MENTIONS_CURSOR, nextAfter)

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
    // Posts whose text names nothing we know. They are left behind by the
    // cursor, so this is a property of the corpus, not a queue.
    without_matches: skipped.length,
    remaining: await missingMentionCount(),
    after,
    next_after: nextAfter,
    wrapped,
    dry,
  })
}

export async function GET(request: NextRequest) {
  return handle(request)
}

export async function POST(request: NextRequest) {
  return handle(request)
}
