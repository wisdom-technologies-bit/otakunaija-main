/**
 * Database side of the qualified-view pipeline.
 *
 * No raw IP, no raw user-agent, no cookie value: only the rotating
 * `visitor_hash` (sha256 of VIEW_HASH_SECRET + UTC day + IP + UA family) and a
 * boolean verdict with a reason. The unique key (post_id, day, visitor_hash)
 * makes the beacon idempotent: a visitor is one row per post per day.
 */

import { sql } from "@/lib/db"
import { VIEW_RAW_RETENTION_DAYS } from "./constants"
import type { DisqualificationReason } from "./view-quality"

export type PostForView = { id: number; contributor_id: number | null }

export async function getPostForView(postId: number): Promise<PostForView | null> {
  const rows = (await sql`
    SELECT id, contributor_id FROM posts WHERE id = ${postId} LIMIT 1
  `) as unknown as PostForView[]
  return rows[0] ?? null
}

export async function findViewEvent(
  postId: number,
  day: string,
  visitorHash: string,
): Promise<{ qualified: boolean; reason: string | null } | null> {
  const rows = (await sql`
    SELECT qualified, reason
      FROM post_view_events
     WHERE post_id = ${postId} AND day = ${day}::date AND visitor_hash = ${visitorHash}
     LIMIT 1
  `) as unknown as { qualified: boolean; reason: string | null }[]
  return rows[0] ?? null
}

/**
 * Records one event. A later visit on the same day can upgrade an unqualified
 * row to qualified (a reader who scrolled away after 3 seconds and came back to
 * read properly), but can never downgrade a qualified one.
 */
export async function recordViewEvent(input: {
  postId: number
  day: string
  visitorHash: string
  qualified: boolean
  dwellMs: number
  reason: DisqualificationReason | null
}): Promise<void> {
  await sql`
    INSERT INTO post_view_events (post_id, day, visitor_hash, qualified, dwell_ms, reason)
    VALUES (
      ${input.postId},
      ${input.day}::date,
      ${input.visitorHash},
      ${input.qualified},
      ${input.dwellMs},
      ${input.reason}
    )
    ON CONFLICT (post_id, day, visitor_hash) DO UPDATE
       SET qualified = post_view_events.qualified OR EXCLUDED.qualified,
           dwell_ms = GREATEST(COALESCE(post_view_events.dwell_ms, 0), COALESCE(EXCLUDED.dwell_ms, 0)),
           reason = CASE
                      WHEN post_view_events.qualified OR EXCLUDED.qualified THEN NULL
                      ELSE EXCLUDED.reason
                    END
  `
}

/** Aggregates raw events into the daily rollup. Idempotent. */
export async function aggregateDailyQualifiedViews(): Promise<{ rows: number }> {
  const rows = (await sql`
    INSERT INTO post_daily_qualified_views (post_id, day, qualified_uniques, raw_events)
    SELECT post_id,
           day,
           COUNT(*) FILTER (WHERE qualified)::int AS qualified_uniques,
           COUNT(*)::int AS raw_events
      FROM post_view_events
     GROUP BY post_id, day
    ON CONFLICT (post_id, day) DO UPDATE
       SET qualified_uniques = EXCLUDED.qualified_uniques,
           raw_events = EXCLUDED.raw_events
    RETURNING post_id
  `) as unknown as { post_id: number }[]
  return { rows: rows.length }
}

/** Deletes raw events past the retention window (after aggregation). */
export async function pruneRawViewEvents(days = VIEW_RAW_RETENTION_DAYS): Promise<{ deleted: number }> {
  const rows = (await sql`
    WITH removed AS (
      DELETE FROM post_view_events
       WHERE day < current_date - ${days}::int
      RETURNING id
    )
    SELECT COUNT(*)::int AS deleted FROM removed
  `) as unknown as { deleted: number }[]
  return { deleted: rows[0]?.deleted ?? 0 }
}
