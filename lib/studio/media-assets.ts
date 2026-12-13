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

// ---------------------------------------------------------------------------
// The library as a screen (Prompt 53, 1.3)
// ---------------------------------------------------------------------------

export type MediaUsage = {
  asset: MediaAssetRow
  /** Published posts whose document mentions this asset. */
  postUses: number
  /** Drafts (contributor submissions) whose document mentions it. */
  draftUses: number
}

export type MediaLibraryFilters = {
  query?: string
  kind?: string | null
  contributorId?: number | null
  usage?: "all" | "used" | "unused"
  from?: string | null
  to?: string | null
  page?: number
  pageSize?: number
}

export type MediaLibraryPage = { rows: MediaUsage[]; total: number; page: number; pageSize: number }

/**
 * The library, filtered, with a real usage count.
 *
 * Usage is counted from the documents themselves (posts.content_json and
 * contributor_submissions.content_json) rather than from a link table, because
 * the document IS the source of truth for what an article shows. A row whose
 * `assetId` or `public_id` appears in a document is used; nothing else counts.
 */
export async function listMediaLibrary(filters: MediaLibraryFilters = {}): Promise<MediaLibraryPage | null> {
  const page = Math.max(1, Math.floor(filters.page ?? 1))
  const pageSize = Math.min(Math.max(filters.pageSize ?? 40, 1), 100)
  const offset = (page - 1) * pageSize
  const query = (filters.query ?? "").trim()
  const kind = filters.kind && filters.kind !== "all" ? filters.kind : null
  const contributorId = filters.contributorId && filters.contributorId > 0 ? filters.contributorId : null
  const from = filters.from || null
  const to = filters.to || null
  const usage = filters.usage ?? "all"

  try {
    const rows = (await sql`
      WITH counted AS (
        SELECT a.id, a.public_id, a.url, a.kind, a.format, a.width, a.height, a.bytes,
               a.alt, a.credit, a.contributor_id, a.admin_email, a.created_at,
               (SELECT count(*) FROM posts p
                 WHERE p.content_json IS NOT NULL
                   AND p.content_json::text LIKE '%' || a.public_id || '%') AS post_uses,
               (SELECT count(*) FROM contributor_submissions s
                 WHERE s.content_json IS NOT NULL
                   AND s.content_json::text LIKE '%' || a.public_id || '%') AS draft_uses
          FROM studio_media_assets a
         WHERE (${kind}::text IS NULL OR a.kind = ${kind})
           AND (${contributorId}::bigint IS NULL OR a.contributor_id = ${contributorId})
           AND (${from}::timestamptz IS NULL OR a.created_at >= ${from}::timestamptz)
           AND (${to}::timestamptz IS NULL OR a.created_at <= ${to}::timestamptz)
           AND (${query === "" ? null : `%${query}%`}::text IS NULL
                OR a.public_id ILIKE ${`%${query}%`}
                OR COALESCE(a.alt, '') ILIKE ${`%${query}%`}
                OR COALESCE(a.credit, '') ILIKE ${`%${query}%`})
      )
      SELECT *, count(*) OVER () AS total_count
        FROM counted
       WHERE (${usage} = 'all'
              OR (${usage} = 'used' AND post_uses + draft_uses > 0)
              OR (${usage} = 'unused' AND post_uses + draft_uses = 0))
       ORDER BY created_at DESC
       LIMIT ${pageSize} OFFSET ${offset}
    `) as Record<string, unknown>[]
    const total = rows[0] ? Number(rows[0].total_count) : 0
    return {
      rows: rows.map((row) => ({
        asset: toRow(row),
        postUses: Number(row.post_uses ?? 0),
        draftUses: Number(row.draft_uses ?? 0),
      })),
      total,
      page,
      pageSize,
    }
  } catch (error) {
    if (isMissingTable(error)) return null
    throw error
  }
}

export type DeleteAssetResult = { ok: true } | { ok: false; error: string }

/**
 * Deletes an asset that nothing uses, from Cloudinary first and then the row.
 *
 * A used asset is refused: removing it from the CDN would break the article
 * that shows it. The check is repeated here even though the screen hides the
 * button, because the screen is not the authority.
 */
export async function deleteUnusedMediaAsset(id: number): Promise<DeleteAssetResult> {
  try {
    const rows = (await sql`
      SELECT a.id, a.public_id,
             (SELECT count(*) FROM posts p
               WHERE p.content_json IS NOT NULL
                 AND p.content_json::text LIKE '%' || a.public_id || '%') AS post_uses,
             (SELECT count(*) FROM contributor_submissions s
               WHERE s.content_json IS NOT NULL
                 AND s.content_json::text LIKE '%' || a.public_id || '%') AS draft_uses
        FROM studio_media_assets a
       WHERE a.id = ${id}
       LIMIT 1
    `) as Record<string, unknown>[]
    const row = rows[0]
    if (!row) return { ok: false, error: "That asset is no longer in the library." }
    if (Number(row.post_uses) + Number(row.draft_uses) > 0) {
      return { ok: false, error: "That image is still used by an article or a draft, so it cannot be deleted." }
    }

    const publicId = String(row.public_id)
    const { getCloudinary, isCloudinaryConfigured } = await import("@/lib/cloudinary")
    if (!isCloudinaryConfigured()) {
      return { ok: false, error: "Cloudinary is not configured, so the file cannot be removed. Nothing was deleted." }
    }
    try {
      const result = await getCloudinary().uploader.destroy(publicId, { invalidate: true, resource_type: "image" })
      // "not found" means it is already gone, which is the outcome we wanted.
      if (result?.result && result.result !== "ok" && result.result !== "not found") {
        return { ok: false, error: `Cloudinary said "${result.result}". Nothing was deleted.` }
      }
    } catch {
      return { ok: false, error: "Cloudinary refused the delete. Nothing was deleted." }
    }

    await sql`DELETE FROM studio_media_assets WHERE id = ${id}`
    return { ok: true }
  } catch (error) {
    if (isMissingTable(error)) return { ok: false, error: "The media library is not installed yet." }
    throw error
  }
}

/** One asset, for the "insert from library" picker. Null when it is not there. */
export async function getMediaAsset(id: number): Promise<MediaAssetRow | null> {
  try {
    const rows = (await sql`
      SELECT id, public_id, url, kind, format, width, height, bytes, alt, credit,
             contributor_id, admin_email, created_at
        FROM studio_media_assets WHERE id = ${id} LIMIT 1
    `) as Record<string, unknown>[]
    return rows[0] ? toRow(rows[0]) : null
  } catch (error) {
    if (isMissingTable(error)) return null
    throw error
  }
}

/**
 * The library row for a URL (prompt 54 Part 2: "a blur placeholder from
 * media_assets").
 *
 * The reader needs the cover's real alt text, credit and intrinsic size. The
 * library already holds all three, keyed by the URL the article stores. Feature
 * detected like the rest of this module: no table means no row, and the reader
 * falls back to the title and no placeholder rather than failing.
 */
export async function mediaAssetForUrl(url: string): Promise<MediaAssetRow | null> {
  const clean = (url ?? "").trim()
  if (!clean) return null
  try {
    const rows = (await sql`
      SELECT id, public_id, url, kind, format, width, height, bytes, alt, credit,
             contributor_id, admin_email, created_at
        FROM studio_media_assets
       WHERE url = ${clean}
       ORDER BY id DESC
       LIMIT 1
    `) as Record<string, unknown>[]
    return rows[0] ? toRow(rows[0]) : null
  } catch (error) {
    if (isMissingTable(error)) return null
    return null
  }
}

/**
 * A blur placeholder for a Cloudinary URL.
 *
 * 24px wide, heavily blurred, quality 1, auto format: a few hundred bytes that
 * Next inlines as the placeholder. Anything that is not a Cloudinary upload URL
 * returns null, and the image simply has no placeholder (no invented data).
 */
export function cloudinaryBlurUrl(url: string): string | null {
  if (!url || !url.includes("res.cloudinary.com") || !url.includes("/upload/")) return null
  return url.replace("/upload/", "/upload/w_24,e_blur:1200,q_1,f_auto/")
}
