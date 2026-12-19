/**
 * A cursor, one per job, for walks that must finish.
 *
 * The entity sweep and the mentions backfill both read a collection a page at a
 * time. Without somewhere to remember where they stopped, "the next batch" is
 * always the same batch:
 *
 *  - the sweep re-read AniList's page 1 every run, so the table could never
 *    grow past pages * perPage;
 *  - the mentions backfill re-scanned the newest posts that produced no
 *    mentions, so once enough of those piled up at the top the walk stopped
 *    moving altogether and `remaining` never fell.
 *
 * One row per job fixes both. Values are opaque to this module: a page number
 * for a sweep, a row id for a backfill.
 *
 * Feature-detected on purpose. If docs/sql/entities-53b-sync-state.sql has not
 * been applied the read returns 0 and the write is dropped, which is exactly
 * the behaviour the jobs had before this table existed: they still work, they
 * just start from the beginning each time.
 */
import { sql } from "@/lib/db"

export async function readSyncCursor(kind: string): Promise<number> {
  try {
    const rows = (await sql`
      SELECT cursor FROM entity_sync_state WHERE kind = ${kind} LIMIT 1
    `) as { cursor: number | string }[]
    const value = Number(rows[0]?.cursor ?? 0)
    return Number.isFinite(value) && value > 0 ? Math.trunc(value) : 0
  } catch {
    return 0
  }
}

export async function writeSyncCursor(kind: string, value: number): Promise<void> {
  const safe = Number.isFinite(value) ? Math.max(0, Math.trunc(value)) : 0
  try {
    await sql`
      INSERT INTO entity_sync_state (kind, cursor, updated_at)
      VALUES (${kind}, ${safe}, NOW())
      ON CONFLICT (kind) DO UPDATE SET cursor = EXCLUDED.cursor, updated_at = NOW()
    `
  } catch {
    // No table yet. Nothing to do: the job will start at the top next time.
  }
}
