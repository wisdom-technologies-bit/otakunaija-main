/**
 * The media library: one row per accepted upload.
 *
 * Before this, an upload left nothing behind but a URL inside one article, so
 * nobody could answer "who uploaded this, is it credited, is it used anywhere
 * else, can I reuse it". Every accepted upload is now recorded here.
 *
 * Degrades like the rest of the studio: if docs/sql/studio-52.sql has not been
 * run, `recordMediaAsset` returns `null` and the upload still succeeds. A
 * library that is missing must never cost a contributor their image.
 */
import { sql } from "@/lib/db"

export type MediaAssetRow = {
  id: number
  publicId: string
  url: string
  kind: string
  format: string | null
  width: number | null
  height: number | null
  bytes: number | null
  alt: string | null
  credit: string | null
  contributorId: number | null
  adminEmail: string | null
  createdAt: string
}

export type NewMediaAsset = {
  publicId: string
  url: string
  kind: string
  format?: string
  width?: number
  height?: number
  bytes?: number
}

export type MediaActor = { role: "contributor"; contributorId: number } | { role: "admin"; email: string }

/** `42P01` is "undefined_table": the SQL has not been run yet. */
function isMissingTable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "42P01"
}

export async function recordMediaAsset(
  asset: NewMediaAsset,
  actor: MediaActor | null,
): Promise<MediaAssetRow | null> {
  const contributorId = actor?.role === "contributor" ? actor.contributorId : null
  const adminEmail = actor?.role === "admin" ? actor.email : null
  try {
    const rows = (await sql`
      INSERT INTO studio_media_assets
        (public_id, url, kind, format, width, height, bytes, contributor_id, admin_email)
      VALUES
        (${asset.publicId}, ${asset.url}, ${asset.kind}, ${asset.format ?? null},
         ${asset.width ?? null}, ${asset.height ?? null}, ${asset.bytes ?? null},
         ${contributorId}, ${adminEmail})
      ON CONFLICT (public_id) DO UPDATE
        SET url = EXCLUDED.url,
            width = COALESCE(EXCLUDED.width, studio_media_assets.width),
            height = COALESCE(EXCLUDED.height, studio_media_assets.height),
            bytes = COALESCE(EXCLUDED.bytes, studio_media_assets.bytes)
      RETURNING id, public_id, url, kind, format, width, height, bytes, alt, credit,
                contributor_id, admin_email, created_at
    `) as Record<string, unknown>[]
    return rows[0] ? toRow(rows[0]) : null
  } catch (error) {
    if (isMissingTable(error)) return null
    // A library write must never break an upload that already succeeded.
    return null
  }
}

function toRow(row: Record<string, unknown>): MediaAssetRow {
  return {
    id: Number(row.id),
    publicId: String(row.public_id),
    url: String(row.url),
    kind: String(row.kind),
    format: row.format == null ? null : String(row.format),
    width: row.width == null ? null : Number(row.width),
    height: row.height == null ? null : Number(row.height),
    bytes: row.bytes == null ? null : Number(row.bytes),
    alt: row.alt == null ? null : String(row.alt),
    credit: row.credit == null ? null : String(row.credit),
    contributorId: row.contributor_id == null ? null : Number(row.contributor_id),
    adminEmail: row.admin_email == null ? null : String(row.admin_email),
    createdAt: String(row.created_at),
  }
}

/** Newest first. `null` means the library table is not there yet. */
export async function listMediaAssets(options: { limit?: number; kind?: string } = {}): Promise<MediaAssetRow[] | null> {
  const limit = Math.min(Math.max(options.limit ?? 60, 1), 200)
  try {
    const rows = (await sql`
      SELECT id, public_id, url, kind, format, width, height, bytes, alt, credit,
             contributor_id, admin_email, created_at
        FROM studio_media_assets
       WHERE (${options.kind ?? null}::text IS NULL OR kind = ${options.kind ?? null})
       ORDER BY created_at DESC
       LIMIT ${limit}
    `) as Record<string, unknown>[]
    return rows.map(toRow)
  } catch (error) {
    if (isMissingTable(error)) return null
    throw error
  }
}

/**
 * Alt text and credit are properties of the asset, not of one use of it, so
 * filling them here saves the next contributor from retyping them.
 */
export async function setMediaAssetText(
  id: number,
  text: { alt?: string | null; credit?: string | null },
): Promise<boolean> {
  try {
    await sql`
      UPDATE studio_media_assets
         SET alt = COALESCE(${text.alt ?? null}, alt),
             credit = COALESCE(${text.credit ?? null}, credit)
       WHERE id = ${id}
    `
    return true
  } catch (error) {
    if (isMissingTable(error)) return false
    throw error
  }
}
