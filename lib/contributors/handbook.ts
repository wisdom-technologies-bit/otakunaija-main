/**
 * The writers' handbook: storage, seeding, revisions and feedback.
 *
 * Before prompt 54 the handbook was JSX and could only be changed by a
 * developer. It is now `handbook_pages` rows whose body is the same
 * ProseMirror document an article uses, edited at `/admin/studio/handbook`
 * and rendered by `StudioRenderer`.
 *
 * Everything here is feature-detected. A deploy that lands before
 * `docs/sql/reader-54.sql` has been run does not 500: `handbookAvailable()`
 * returns false, the public page falls back to the seed text and the admin
 * page shows a "database update pending" notice.
 */

import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { HANDBOOK_SEED, toDoc } from "./handbook-seed"

export type HandbookPage = {
  id: number
  slug: string
  title: string
  bodyJson: unknown
  sortOrder: number
  published: boolean
  updatedAt: Date
  updatedBy: string | null
}

export type HandbookFeedback = {
  id: number
  pageSlug: string
  helpful: boolean
  note: string | null
  createdAt: Date
}

function missingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "42P01" || /relation .* does not exist/i.test(String((error as Error)?.message ?? ""))
}

function mapPage(row: Record<string, unknown>): HandbookPage {
  return {
    id: Number(row.id),
    slug: String(row.slug),
    title: String(row.title),
    bodyJson: row.body_json ?? { type: "doc", content: [] },
    sortOrder: Number(row.sort_order ?? 0),
    published: Boolean(row.published),
    updatedAt: new Date(String(row.updated_at)),
    updatedBy: row.updated_by ? String(row.updated_by) : null,
  }
}

let cachedAvailable: { at: number; value: boolean } | null = null

/** Is the handbook table there? Cached for 30s so a render probes once. */
export async function handbookAvailable(): Promise<boolean> {
  if (cachedAvailable && Date.now() - cachedAvailable.at < 30_000) return cachedAvailable.value
  let value = false
  try {
    const rows = (await sql`
      SELECT to_regclass('public.handbook_pages') IS NOT NULL AS present
    `) as { present: boolean }[]
    value = Boolean(rows[0]?.present)
  } catch {
    value = false
  }
  cachedAvailable = { at: Date.now(), value }
  return value
}

/** Test hook. */
export function resetHandbookAvailabilityCache(): void {
  cachedAvailable = null
}

/** Seed text, shaped like a stored page, for the pre-SQL window. */
export function seedPages(): HandbookPage[] {
  const epoch = new Date(0)
  return HANDBOOK_SEED.map((page, index) => ({
    id: -(index + 1),
    slug: page.slug,
    title: page.title,
    bodyJson: toDoc(page.blocks),
    sortOrder: page.sortOrder,
    published: true,
    updatedAt: epoch,
    updatedBy: null,
  }))
}

/**
 * Insert any seed page whose slug is missing.
 *
 * Idempotent in the way that matters: `ON CONFLICT (slug) DO NOTHING` means an
 * editor's changes are never overwritten, and running it on every deploy is
 * safe. Returns how many pages it inserted, so the admin screen can say so.
 */
export async function ensureHandbookSeeded(): Promise<number> {
  if (!(await handbookAvailable())) return 0
  let inserted = 0
  for (const page of HANDBOOK_SEED) {
    try {
      const rows = (await sql`
        INSERT INTO handbook_pages (slug, title, body_json, sort_order, published, updated_by)
        VALUES (${page.slug}, ${page.title}, ${JSON.stringify(toDoc(page.blocks))}::jsonb,
                ${page.sortOrder}, true, 'seed')
        ON CONFLICT (slug) DO NOTHING
        RETURNING id
      `) as { id: number }[]
      inserted += rows.length
    } catch (error) {
      logOnce("handbook-seed", error)
    }
  }
  return inserted
}

/** Published pages, in reading order. Falls back to the seed before the SQL. */
export async function listPublishedHandbookPages(): Promise<HandbookPage[]> {
  if (!(await handbookAvailable())) return seedPages()
  try {
    const rows = (await sql`
      SELECT id, slug, title, body_json, sort_order, published, updated_at, updated_by
        FROM handbook_pages
       WHERE published = true
       ORDER BY sort_order ASC, id ASC
    `) as unknown as Record<string, unknown>[]
    if (rows.length === 0) {
      // A fresh table before the first seed: show the prose rather than nothing.
      await ensureHandbookSeeded()
      return seedPages()
    }
    return rows.map(mapPage)
  } catch (error) {
    if (missingTable(error)) return seedPages()
    logOnce("handbook-list", error)
    return seedPages()
  }
}

/** Every page, published or not. Admin only. */
export async function listAllHandbookPages(): Promise<HandbookPage[]> {
  if (!(await handbookAvailable())) return []
  try {
    const rows = (await sql`
      SELECT id, slug, title, body_json, sort_order, published, updated_at, updated_by
        FROM handbook_pages
       ORDER BY sort_order ASC, id ASC
    `) as unknown as Record<string, unknown>[]
    return rows.map(mapPage)
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}

export async function getHandbookPage(slug: string): Promise<HandbookPage | null> {
  if (!(await handbookAvailable())) {
    return seedPages().find((page) => page.slug === slug) ?? null
  }
  try {
    const rows = (await sql`
      SELECT id, slug, title, body_json, sort_order, published, updated_at, updated_by
        FROM handbook_pages
       WHERE slug = ${slug}
       LIMIT 1
    `) as unknown as Record<string, unknown>[]
    return rows[0] ? mapPage(rows[0]) : null
  } catch (error) {
    if (missingTable(error)) return seedPages().find((page) => page.slug === slug) ?? null
    throw error
  }
}

export type SaveHandbookInput = {
  slug: string
  title: string
  bodyJson: unknown
  sortOrder: number
  published: boolean
  editorEmail: string
}

export type SaveHandbookResult =
  | { ok: true; page: HandbookPage }
  | { ok: false; reason: "unavailable" | "invalid" | "failed"; message?: string }

const SLUG_RE = /^[a-z0-9]+(-[a-z0-9]+)*$/

/**
 * Upsert a page and append a revision.
 *
 * The revision row goes into `content_revisions` with entity_type
 * 'handbook_page', so the product keeps ONE history mechanism. Both writes are
 * one statement, so Neon's one-statement-per-request driver keeps them atomic.
 */
export async function saveHandbookPage(input: SaveHandbookInput): Promise<SaveHandbookResult> {
  if (!(await handbookAvailable())) return { ok: false, reason: "unavailable" }
  const slug = input.slug.trim()
  const title = input.title.trim()
  if (!SLUG_RE.test(slug) || slug.length > 80) {
    return { ok: false, reason: "invalid", message: "Slug must be lowercase words joined by hyphens." }
  }
  if (title.length < 1 || title.length > 160) {
    return { ok: false, reason: "invalid", message: "Title must be 1-160 characters." }
  }
  if (typeof input.bodyJson !== "object" || input.bodyJson === null) {
    return { ok: false, reason: "invalid", message: "The page body must be a document." }
  }

  try {
    const rows = (await sql`
      WITH upserted AS (
        INSERT INTO handbook_pages (slug, title, body_json, sort_order, published, updated_at, updated_by)
        VALUES (${slug}, ${title}, ${JSON.stringify(input.bodyJson)}::jsonb,
                ${input.sortOrder}::int, ${input.published}::boolean, now(), ${input.editorEmail}::text)
        ON CONFLICT (slug) DO UPDATE
          SET title = EXCLUDED.title,
              body_json = EXCLUDED.body_json,
              sort_order = EXCLUDED.sort_order,
              published = EXCLUDED.published,
              updated_at = now(),
              updated_by = EXCLUDED.updated_by
        RETURNING id, slug, title, body_json, sort_order, published, updated_at, updated_by
      ), revision AS (
        INSERT INTO content_revisions
          (entity_type, entity_id, editor_email, version, title, content_json, reason)
        SELECT 'handbook_page', id, ${input.editorEmail}::text,
               COALESCE((SELECT max(version) + 1 FROM content_revisions
                          WHERE entity_type = 'handbook_page' AND entity_id = upserted.id), 1),
               title, body_json, 'admin_edit'
          FROM upserted
        RETURNING id
      )
      SELECT id, slug, title, body_json, sort_order, published, updated_at, updated_by
        FROM upserted
    `) as unknown as Record<string, unknown>[]
    if (!rows[0]) return { ok: false, reason: "failed" }
    return { ok: true, page: mapPage(rows[0]) }
  } catch (error) {
    if (missingTable(error)) return { ok: false, reason: "unavailable" }
    logOnce("handbook-save", error)
    return { ok: false, reason: "failed", message: "The page could not be saved." }
  }
}

/** Append-only history for one page, newest first. */
export async function handbookRevisions(slug: string, limit = 10): Promise<
  { id: number; version: number; title: string | null; createdAt: Date; editor: string | null }[]
> {
  if (!(await handbookAvailable())) return []
  try {
    const rows = (await sql`
      SELECT r.id, r.version, r.title, r.created_at, r.editor_email
        FROM content_revisions r
        JOIN handbook_pages p ON p.id = r.entity_id
       WHERE r.entity_type = 'handbook_page' AND p.slug = ${slug}
       ORDER BY r.created_at DESC
       LIMIT ${limit}::int
    `) as unknown as Record<string, unknown>[]
    return rows.map((row) => ({
      id: Number(row.id),
      version: Number(row.version),
      title: row.title ? String(row.title) : null,
      createdAt: new Date(String(row.created_at)),
      editor: row.editor_email ? String(row.editor_email) : null,
    }))
  } catch (error) {
    if (missingTable(error)) return []
    logOnce("handbook-revisions", error)
    return []
  }
}

export type FeedbackInput = {
  pageSlug: string
  helpful: boolean
  note?: string | null
  ipHash: string | null
}

/** Store one answer. Plain text only; the note is capped at 500 characters. */
export async function recordHandbookFeedback(input: FeedbackInput): Promise<boolean> {
  if (!(await handbookAvailable())) return false
  const note = (input.note ?? "").trim().slice(0, 500) || null
  try {
    await sql`
      INSERT INTO handbook_feedback (page_slug, helpful, note, ip_hash)
      VALUES (${input.pageSlug}::text, ${input.helpful}::boolean, ${note}::text, ${input.ipHash}::text)
    `
    return true
  } catch (error) {
    if (missingTable(error)) return false
    logOnce("handbook-feedback", error)
    return false
  }
}

export type FeedbackSummary = {
  pageSlug: string
  yes: number
  no: number
  notes: { note: string; helpful: boolean; createdAt: Date }[]
}

/** Admin feedback list, grouped by page. */
export async function listHandbookFeedback(limit = 200): Promise<FeedbackSummary[]> {
  if (!(await handbookAvailable())) return []
  try {
    const rows = (await sql`
      SELECT page_slug, helpful, note, created_at
        FROM handbook_feedback
       ORDER BY created_at DESC
       LIMIT ${limit}::int
    `) as unknown as Record<string, unknown>[]
    const byPage = new Map<string, FeedbackSummary>()
    for (const row of rows) {
      const slug = String(row.page_slug)
      const entry = byPage.get(slug) ?? { pageSlug: slug, yes: 0, no: 0, notes: [] }
      if (Boolean(row.helpful)) entry.yes += 1
      else entry.no += 1
      if (row.note) {
        entry.notes.push({
          note: String(row.note),
          helpful: Boolean(row.helpful),
          createdAt: new Date(String(row.created_at)),
        })
      }
      byPage.set(slug, entry)
    }
    return [...byPage.values()].sort((a, b) => b.yes + b.no - (a.yes + a.no))
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}
