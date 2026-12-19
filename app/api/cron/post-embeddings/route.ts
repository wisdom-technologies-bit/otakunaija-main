import { NextRequest, NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { embedText, toVectorLiteral } from "@/lib/blog/embeddings"
import { embeddingsAvailable } from "@/lib/related"

/**
 * Fills `posts.embedding` for articles published before the column existed, or
 * before the embeddings step ran.
 *
 *   GET /api/cron/post-embeddings?limit=50
 *   Authorization: Bearer $CRON_SECRET
 *
 * Safe to run repeatedly: it only touches rows whose embedding is still NULL.
 * Point a cron at it until `remaining` reaches 0. Until it has run, the article
 * page falls back to full-text similarity, so nothing is broken in the meantime.
 */

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 200
/** Enough of the body to carry the subject; the whole article is not needed. */
const EMBEDDING_TEXT_LIMIT = 2_000

function authorized(request: NextRequest): boolean {
  const secret = process.env.CRON_SECRET
  if (!secret) return false
  return request.headers.get("authorization") === `Bearer ${secret}`
}

async function remaining(): Promise<number> {
  const rows = (await sql`
    SELECT count(*)::int AS remaining FROM posts
     WHERE embedding IS NULL AND archived_at IS NULL AND published_at <= NOW()
  `) as { remaining: number }[]
  return Number(rows[0]?.remaining ?? 0)
}

async function handle(request: NextRequest) {
  if (!authorized(request)) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  }
  if (!(await embeddingsAvailable())) {
    return NextResponse.json(
      {
        error: "pgvector_missing",
        hint: "Run docs/sql/similar-embeddings.sql in the Neon SQL editor. Until then the site uses full-text similarity.",
      },
      { status: 503 },
    )
  }

  const params = request.nextUrl.searchParams
  const requested = Number.parseInt(params.get("limit") ?? "", 10)
  const limit = Number.isFinite(requested) ? Math.min(Math.max(requested, 1), MAX_LIMIT) : DEFAULT_LIMIT

  const rows = (await sql`
    SELECT id, title, excerpt, content
      FROM posts
     WHERE embedding IS NULL AND archived_at IS NULL AND published_at <= NOW()
     ORDER BY published_at DESC
     LIMIT ${limit}::int
  `) as { id: number; title: string; excerpt: string | null; content: string }[]

  let updated = 0
  for (const row of rows) {
    const literal = toVectorLiteral(embedText(`${row.title} ${row.excerpt ?? ""} ${row.content}`.slice(0, EMBEDDING_TEXT_LIMIT)))
    try {
      await sql`UPDATE posts SET embedding = ${literal}::vector WHERE id = ${row.id}`
      updated += 1
    } catch {
      // One bad row must not stop the sweep; it stays NULL and is retried.
    }
  }

  return NextResponse.json({ scanned: rows.length, updated, remaining: await remaining() })
}

export async function GET(request: NextRequest) {
  return handle(request)
}

export async function POST(request: NextRequest) {
  return handle(request)
}
