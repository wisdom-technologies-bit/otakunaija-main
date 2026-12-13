/**
 * Archiving, as the brief describes it (prompt 54 Part 4.6).
 *
 * `posts` holds published rows only, so taking an article down means:
 *
 *   1. copy the whole document into `post_archive` (the words are never lost),
 *   2. DELETE the `posts` row (so no public query can ever return it, whatever
 *      it forgets to filter),
 *   3. write a tombstone for the slug, so a later article cannot quietly
 *      inherit an address readers already shared,
 *   4. drop the entity mentions and revalidate every public surface.
 *
 * One statement does 1-3 together, so a crash between them is impossible.
 *
 * The old URL then answers 410 Gone (or a 301 to the replacement when one was
 * chosen). Unarchiving restores the document as a DRAFT, never straight to
 * published: an article that was taken down for a reason does not go back up
 * without a person looking at it again.
 */
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { syncMentions } from "@/lib/studio/mentions"
import { revalidatePostSurfaces, safeRevalidatePath } from "@/lib/studio/revalidate"

export type ArchiveResult =
  | { ok: true; slug: string; archivedId: number }
  | { ok: false; reason: "not_found" }

export async function archivePost(input: {
  postId?: number
  slug?: string
  reason?: string | null
  archivedBy?: string | null
  /** When set, the old URL answers 301 to this slug instead of 410. */
  replacedBy?: string | null
}): Promise<ArchiveResult> {
  const postId = Number.isInteger(input.postId) ? Number(input.postId) : null
  const slug = (input.slug ?? "").trim() || null
  if (postId === null && !slug) return { ok: false, reason: "not_found" }

  const rows = (await sql`
    WITH moved AS (
      INSERT INTO post_archive
        (post_id, slug, title, excerpt, content, content_json, cover_image,
         cover_alt, cover_credit, category, author, tags, read_time,
         contributor_id, submission_id, published_at, created_at, archived_by,
         reason, replaced_by)
      SELECT p.id, p.slug, p.title, p.excerpt, p.content, p.content_json,
             p.cover_image, p.cover_alt, p.cover_credit, p.category, p.author,
             p.tags, p.read_time, p.contributor_id, p.submission_id,
             p.published_at, p.created_at,
             ${input.archivedBy ?? null}::text,
             ${input.reason ?? null}::text,
             ${input.replacedBy ?? null}::text
        FROM posts p
       WHERE (${postId}::int IS NOT NULL AND p.id = ${postId}::int)
          OR (${postId}::int IS NULL AND p.slug = ${slug}::text)
      RETURNING id, post_id, slug
    ), removed AS (
      DELETE FROM posts p
       USING moved m
       WHERE p.id = m.post_id
      RETURNING p.id, p.slug
    ), tombstone AS (
      INSERT INTO post_slug_tombstones (slug, post_id, reason, replaced_by)
      SELECT m.slug, m.post_id, ${input.reason ?? null}::text, ${input.replacedBy ?? null}::text
        FROM moved m
      ON CONFLICT (slug) DO UPDATE
        SET post_id = EXCLUDED.post_id,
            archived_at = now(),
            reason = EXCLUDED.reason,
            replaced_by = EXCLUDED.replaced_by
      RETURNING slug
    )
    SELECT id, post_id, slug FROM moved
  `) as unknown as { id: number; post_id: number; slug: string }[]

  const row = rows[0]
  if (!row) return { ok: false, reason: "not_found" }

  // Mentions live in their own table; a row pointing at a post that no longer
  // exists keeps a topic page listing a dead article.
  await syncMentions("post", Number(row.post_id), []).catch((error) => logOnce("archive-mentions", error))

  clearTombstoneCache()
  revalidatePostSurfaces({ slug: row.slug })
  safeRevalidatePath("/admin/posts")
  safeRevalidatePath("/admin/reports")
  return { ok: true, slug: String(row.slug), archivedId: Number(row.id) }
}

export type RestoreResult =
  | { ok: true; submissionId: number; title: string }
  | { ok: false; reason: "not_found" }

/**
 * Unarchive: the archived document becomes a DRAFT submission the admin can
 * look over and publish again through publishDocument().
 */
export async function restoreFromArchive(input: {
  archiveId?: number
  slug?: string
}): Promise<RestoreResult> {
  const archiveId = Number.isInteger(input.archiveId) ? Number(input.archiveId) : null
  const slug = (input.slug ?? "").trim() || null
  if (archiveId === null && !slug) return { ok: false, reason: "not_found" }

  const rows = (await sql`
    WITH latest AS (
      SELECT * FROM post_archive
       WHERE (${archiveId}::int IS NOT NULL AND id = ${archiveId}::int)
          OR (${archiveId}::int IS NULL AND slug = ${slug}::text)
       ORDER BY archived_at DESC
       LIMIT 1
    ), draft AS (
      INSERT INTO contributor_submissions
        (contributor_id, author_kind, post_id, title, slug, excerpt, content_md,
         content_json, cover_image, cover_alt, cover_credit, category, tags,
         read_time_override, status, submitted_at)
      SELECT l.contributor_id,
             CASE WHEN l.contributor_id IS NULL THEN 'admin'::text ELSE 'contributor'::text END,
             NULL,
             l.title,
             l.slug,
             l.excerpt,
             l.content,
             l.content_json,
             l.cover_image,
             l.cover_alt,
             l.cover_credit,
             l.category,
             l.tags,
             l.read_time,
             'draft'::text,
             NULL
        FROM latest l
      RETURNING id, title, slug
    ), cleared AS (
      DELETE FROM post_slug_tombstones t
       USING latest l
       WHERE t.slug = l.slug
      RETURNING t.slug
    ), marked AS (
      UPDATE post_archive a
         SET restored_at = now()
        FROM latest l
       WHERE a.id = l.id
      RETURNING a.id
    )
    SELECT id, title, slug FROM draft
  `) as unknown as { id: number; title: string; slug: string }[]

  const row = rows[0]
  if (!row) return { ok: false, reason: "not_found" }

  await sql`
    INSERT INTO workflow_transitions (submission_id, from_status, to_status, actor_type, actor_name, note)
    VALUES (${Number(row.id)}::int, 'archived'::text, 'draft'::text, 'admin', 'admin',
            'Restored from the archive as a draft.'::text)
  `

  clearTombstoneCache()
  revalidatePostSurfaces({ slug: String(row.slug) })
  safeRevalidatePath("/admin/posts")
  safeRevalidatePath("/admin/drafts")
  safeRevalidatePath(`/admin/submissions/${Number(row.id)}`)
  return { ok: true, submissionId: Number(row.id), title: String(row.title) }
}

/**
 * Is this slug a tombstone, and where should the old address go?
 *
 * Cached for 30 seconds in module scope: the middleware calls this on article
 * requests, and one small query every half minute is nothing next to a query per
 * view. A takedown is not urgent to the second.
 */
type TombstoneCache = { at: number; bySlug: Map<string, string | null> }
let cache: TombstoneCache = { at: 0, bySlug: new Map() }
const TTL_MS = 30_000

export async function tombstoneFor(slug: string): Promise<{ found: boolean; replacedBy: string | null }> {
  const now = Date.now()
  if (now - cache.at > TTL_MS) {
    try {
      const rows = (await sql`
        SELECT slug, replaced_by FROM post_slug_tombstones
      `) as unknown as { slug: string; replaced_by: string | null }[]
      cache = { at: now, bySlug: new Map(rows.map((row) => [String(row.slug), row.replaced_by ?? null])) }
    } catch (error) {
      // A missing table (the SQL has not been run) means no tombstones, not a
      // 500 on every article.
      logOnce("tombstone-cache", error)
      cache = { at: now, bySlug: new Map() }
    }
  }
  if (!cache.bySlug.has(slug)) return { found: false, replacedBy: null }
  return { found: true, replacedBy: cache.bySlug.get(slug) ?? null }
}

/** Called after an archive so the next request sees it immediately. */
export function clearTombstoneCache(): void {
  cache = { at: 0, bySlug: new Map() }
}
