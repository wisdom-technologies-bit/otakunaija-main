import { NextResponse } from "next/server"
import { sql } from "@/lib/db"
import { checkLinks, collectExternalLinks } from "@/lib/studio/link-check"
import { linkKey } from "@/lib/studio/link-checks-store"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"
export const maxDuration = 60

/**
 * Nightly broken-link sweep over published articles.
 *
 * Follows the site's cron convention: `Authorization: Bearer $CRON_SECRET`.
 * Each run checks at most `limit` published articles (default 20, oldest
 * checked first) so a backlog drains over a few nights instead of one run
 * timing out. Results go to studio_link_checks; a missing table is reported as
 * "sql pending", never as a crash.
 *
 * Idempotent: re-running replaces the row for the same article and URL.
 */

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`)
}

type PostRow = { id: number; slug: string; content_json: unknown; content: string | null }

function linksFromMarkdown(markdown: string): string[] {
  const hrefs: string[] = []
  const pattern = /\]\((https?:\/\/[^\s)]+)\)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(markdown))) hrefs.push(match[1])
  return hrefs
}

async function handle(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const url = new URL(request.url)
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 20) || 20, 1), 50)

  let posts: PostRow[]
  try {
    posts = (await sql`
      SELECT p.id, p.slug, p.content_json, p.content
        FROM posts p
        LEFT JOIN (
          SELECT post_id, max(checked_at) AS last_checked
            FROM studio_link_checks
           GROUP BY post_id
        ) c ON c.post_id = p.id
       WHERE p.published_at IS NOT NULL
       ORDER BY c.last_checked NULLS FIRST, p.id
       LIMIT ${limit}
    `) as PostRow[]
  } catch {
    return NextResponse.json({ ok: false, reason: "sql-pending", message: "Run docs/sql/studio-52.sql." }, { status: 200 })
  }

  let checkedArticles = 0
  let checkedLinks = 0
  const broken: { slug: string; href: string; status: number }[] = []

  for (const post of posts) {
    const hrefs = post.content_json
      ? collectExternalLinks(post.content_json as never).map((link) => link.href)
      : linksFromMarkdown(post.content ?? "")
    if (hrefs.length === 0) continue

    const results = await checkLinks(hrefs, { limit: 10, concurrency: 4, timeoutMs: 6000 })
    for (const result of results) {
      await sql`
        INSERT INTO studio_link_checks (post_id, url, status, ok, checked_at)
        VALUES (${post.id}, ${linkKey(result.href)}, ${result.status}, ${result.ok}, now())
        ON CONFLICT (post_id, url) DO UPDATE
          SET status = EXCLUDED.status, ok = EXCLUDED.ok, checked_at = EXCLUDED.checked_at
      `
      checkedLinks += 1
      if (!result.ok) broken.push({ slug: post.slug, href: result.href, status: result.status })
    }
    checkedArticles += 1
  }

  return NextResponse.json({ ok: true, articles: checkedArticles, links: checkedLinks, broken })
}

export async function GET(request: Request) {
  return handle(request)
}

export async function POST(request: Request) {
  return handle(request)
}
