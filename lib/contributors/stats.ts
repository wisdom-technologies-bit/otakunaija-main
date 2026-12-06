/**
 * Contributor-facing view numbers.
 *
 * Reads `post_view_events` directly for the 7 and 30 day windows (raw rows are
 * kept for 90 days, so a 30-day window is always complete), and leaves
 * `post_daily_qualified_views` to Phase 2 and to history older than 90 days.
 *
 * "Raw" = every beacon we accepted, one row per visitor per post per day.
 * "Qualified" = the subset that passed every rule (bot, own, dwell, interaction,
 * rate limit). The dashboard explains the gap in one sentence; it never shows
 * money.
 */

import { sql } from "@/lib/db"

export type PostViewStat = {
  postId: number
  title: string
  slug: string
  publishedAt: string
  raw7: number
  qualified7: number
  raw30: number
  qualified30: number
}

export async function getContributorViewStats(contributorId: number): Promise<PostViewStat[]> {
  const rows = (await sql`
    SELECT p.id,
           p.title,
           p.slug,
           p.published_at,
           COUNT(e.id) FILTER (WHERE e.day >= current_date - 6)::int AS raw7,
           COUNT(e.id) FILTER (WHERE e.day >= current_date - 6 AND e.qualified)::int AS qualified7,
           COUNT(e.id)::int AS raw30,
           COUNT(e.id) FILTER (WHERE e.qualified)::int AS qualified30
      FROM posts p
      LEFT JOIN post_view_events e
             ON e.post_id = p.id
            AND e.day >= current_date - 29
     WHERE p.contributor_id = ${contributorId}
     GROUP BY p.id, p.title, p.slug, p.published_at
     ORDER BY qualified30 DESC, p.published_at DESC
  `) as unknown as {
    id: number
    title: string
    slug: string
    published_at: string
    raw7: number
    qualified7: number
    raw30: number
    qualified30: number
  }[]

  return rows.map((row) => ({
    postId: row.id,
    title: row.title,
    slug: row.slug,
    publishedAt: row.published_at,
    raw7: row.raw7,
    qualified7: row.qualified7,
    raw30: row.raw30,
    qualified30: row.qualified30,
  }))
}

export type ViewReasonCount = { reason: string; count: number }

/** Why views were disqualified, for the dashboard's honest explanation. */
export async function getContributorDisqualifiedReasons(contributorId: number): Promise<ViewReasonCount[]> {
  const rows = (await sql`
    SELECT COALESCE(e.reason, 'unknown') AS reason, COUNT(*)::int AS count
      FROM post_view_events e
      JOIN posts p ON p.id = e.post_id
     WHERE p.contributor_id = ${contributorId}
       AND e.qualified = false
       AND e.day >= current_date - 29
     GROUP BY 1
     ORDER BY count DESC
  `) as unknown as { reason: string; count: number }[]
  return rows
}
