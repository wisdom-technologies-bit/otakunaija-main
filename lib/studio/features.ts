/**
 * Feature detection for the studio's additive SQL (docs/sql/studio-51.sql).
 *
 * Render may deploy this build before the owner has run the SQL. Nothing may
 * crash in that window: every studio read is guarded by these checks, and the
 * admin area shows a "database update pending" notice instead of an error.
 */
import { sql } from "@/lib/db"

export type StudioFeatures = {
  /** posts.content_json and contributor_submissions.content_json */
  contentJson: boolean
  /** content_revisions */
  revisions: boolean
  /** contributor_notifications */
  notifications: boolean
  /** contributor_submissions.read_time_override (studio-52, 1.5) */
  submissionExtras: boolean
}

let cached: { at: number; value: StudioFeatures } | null = null
const TTL_MS = 30_000

async function tableExists(name: string): Promise<boolean> {
  try {
    const rows = (await sql`SELECT to_regclass(${`public.${name}`}) IS NOT NULL AS present`) as {
      present: boolean
    }[]
    return Boolean(rows[0]?.present)
  } catch {
    return false
  }
}

async function columnExists(table: string, column: string): Promise<boolean> {
  try {
    const rows = (await sql`
      SELECT 1 AS present
        FROM information_schema.columns
       WHERE table_schema = 'public' AND table_name = ${table} AND column_name = ${column}
       LIMIT 1
    `) as { present: number }[]
    return rows.length > 0
  } catch {
    return false
  }
}

/** Cached for 30s so a page render does not probe four times. */
export async function studioFeatures(): Promise<StudioFeatures> {
  if (cached && Date.now() - cached.at < TTL_MS) return cached.value
  const [contentJsonPosts, contentJsonSubmissions, revisions, notifications, readTimeOverride] =
    await Promise.all([
      columnExists("posts", "content_json"),
      columnExists("contributor_submissions", "content_json"),
      tableExists("content_revisions"),
      tableExists("contributor_notifications"),
      columnExists("contributor_submissions", "read_time_override"),
    ])
  const value: StudioFeatures = {
    contentJson: contentJsonPosts && contentJsonSubmissions,
    revisions,
    notifications,
    submissionExtras: readTimeOverride,
  }
  cached = { at: Date.now(), value }
  return value
}

/** Test hook: forget the cached probe. */
export function resetStudioFeatureCache(): void {
  cached = null
}
