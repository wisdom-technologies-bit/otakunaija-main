/**
 * Writer broadcasts: an editor's note to every writer.
 *
 * Kept separate from site announcements on purpose. Those are read by the
 * public; these are internal, never rendered on the public site, and only a
 * signed-in contributor sees them at the top of the dashboard.
 *
 * Reads are feature-detected: before docs/sql/entities-53.sql is applied the
 * table does not exist and the dashboard simply shows no banner.
 */

import { sql } from "@/lib/db"

export type BroadcastLevel = "info" | "notice" | "urgent"

export type Broadcast = {
  id: number
  title: string
  bodyMd: string
  level: BroadcastLevel
  createdBy: string
  createdAt: Date
  expiresAt: Date | null
}

function missingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "42P01" || /relation .* does not exist/i.test(String((error as Error)?.message ?? ""))
}

function map(row: Record<string, unknown>): Broadcast {
  return {
    id: Number(row.id),
    title: String(row.title),
    bodyMd: String(row.body_md ?? ""),
    level: (String(row.level) as BroadcastLevel) ?? "info",
    createdBy: String(row.created_by ?? ""),
    createdAt: new Date(String(row.created_at)),
    expiresAt: row.expires_at ? new Date(String(row.expires_at)) : null,
  }
}

/** Live broadcasts, newest first. Expired ones drop out on their own. */
export async function liveBroadcasts(limit = 3): Promise<Broadcast[]> {
  try {
    const rows = (await sql`
      SELECT id, title, body_md, level, created_by, created_at, expires_at
        FROM contributor_broadcasts
       WHERE archived_at IS NULL
         AND (expires_at IS NULL OR expires_at > now())
       ORDER BY created_at DESC
       LIMIT ${limit}
    `) as unknown as Record<string, unknown>[]
    return rows.map(map)
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}

/** Every broadcast, for the admin screen, including archived ones. */
export async function allBroadcasts(limit = 50): Promise<(Broadcast & { archivedAt: Date | null })[]> {
  try {
    const rows = (await sql`
      SELECT id, title, body_md, level, created_by, created_at, expires_at, archived_at
        FROM contributor_broadcasts
       ORDER BY created_at DESC
       LIMIT ${limit}
    `) as unknown as Record<string, unknown>[]
    return rows.map((row) => ({ ...map(row), archivedAt: row.archived_at ? new Date(String(row.archived_at)) : null }))
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}

export async function createBroadcast(input: {
  title: string
  bodyMd: string
  level: BroadcastLevel
  createdBy: string
  expiresAt: Date | null
  /** "dashboard" (the default, as before) or "dashboard_email" (prompt 54). */
  delivery?: "dashboard" | "dashboard_email"
}): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  const title = input.title.trim()
  if (title.length === 0 || title.length > 120) return { ok: false, error: "A title of 1 to 120 characters is required." }
  if (input.bodyMd.length > 4000) return { ok: false, error: "That note is too long. Keep it under 4000 characters." }
  try {
    const rows = (await sql`
      INSERT INTO contributor_broadcasts (title, body_md, level, created_by, expires_at, email_delivery)
      VALUES (${title}, ${input.bodyMd}, ${input.level}, ${input.createdBy.slice(0, 200)},
              ${input.expiresAt}, ${input.delivery ?? "dashboard"}::text)
      RETURNING id
    `) as { id: number }[]
    return { ok: true, id: Number(rows[0].id) }
  } catch (error) {
    if (missingTable(error)) return { ok: false, error: "Run docs/sql/entities-53.sql first." }
    throw error
  }
}

export async function archiveBroadcast(id: number): Promise<boolean> {
  try {
    const rows = (await sql`
      UPDATE contributor_broadcasts SET archived_at = now() WHERE id = ${id} AND archived_at IS NULL RETURNING id
    `) as { id: number }[]
    return rows.length > 0
  } catch (error) {
    if (missingTable(error)) return false
    throw error
  }
}
