/**
 * Slugs that moved.
 *
 * Renaming a published article used to break every existing link to it: the old
 * URL became a 404 and the shares, the search result and the WhatsApp forward
 * all died. A rename now records where the old slug went, and the reader route
 * turns the 404 into a permanent redirect.
 *
 * Degrades like the rest of the studio: without docs/sql/studio-52.sql the
 * lookups return null and a rename simply does not record anything.
 */
import { sql } from "@/lib/db"

export type SlugRedirect = { fromSlug: string; toSlug: string; postId: number }

function isMissingTable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "42P01"
}

/**
 * Records `from -> to` and repairs any older redirect that pointed at `from`,
 * so a chain of renames never builds up: a -> b then b -> c leaves a -> c.
 */
export async function recordSlugChange(postId: number, fromSlug: string, toSlug: string): Promise<boolean> {
  const from = fromSlug.trim()
  const to = toSlug.trim()
  if (!from || !to || from === to) return false
  try {
    await sql`
      INSERT INTO studio_slug_redirects (from_slug, to_slug, post_id)
      VALUES (${from}, ${to}, ${postId})
      ON CONFLICT (from_slug) DO UPDATE
        SET to_slug = EXCLUDED.to_slug, post_id = EXCLUDED.post_id
    `
    // Anything that used to point at the old slug now points at the new one.
    await sql`
      UPDATE studio_slug_redirects
         SET to_slug = ${to}
       WHERE to_slug = ${from} AND from_slug <> ${to}
    `
    return true
  } catch (error) {
    if (isMissingTable(error)) return false
    throw error
  }
}

/** The current destination for a slug, following at most three hops. */
export async function resolveSlugRedirect(slug: string): Promise<SlugRedirect | null> {
  let current = slug.trim()
  if (!current) return null
  try {
    for (let hop = 0; hop < 3; hop += 1) {
      const rows = (await sql`
        SELECT from_slug, to_slug, post_id FROM studio_slug_redirects WHERE from_slug = ${current} LIMIT 1
      `) as { from_slug: string; to_slug: string; post_id: number }[]
      const row = rows[0]
      if (!row) return hop === 0 ? null : { fromSlug: slug, toSlug: current, postId: 0 }
      if (row.to_slug === current) return null
      current = row.to_slug
      if (hop === 2) break
      const next = (await sql`
        SELECT 1 FROM studio_slug_redirects WHERE from_slug = ${current} LIMIT 1
      `) as unknown[]
      if (next.length === 0) {
        return { fromSlug: slug, toSlug: current, postId: Number(row.post_id) }
      }
    }
    return { fromSlug: slug, toSlug: current, postId: 0 }
  } catch (error) {
    if (isMissingTable(error)) return null
    throw error
  }
}

/** Every redirect, newest first. Used by the admin page. */
export async function listSlugRedirects(limit = 100): Promise<SlugRedirect[] | null> {
  try {
    const rows = (await sql`
      SELECT from_slug, to_slug, post_id
        FROM studio_slug_redirects
       ORDER BY created_at DESC
       LIMIT ${Math.min(Math.max(limit, 1), 200)}
    `) as { from_slug: string; to_slug: string; post_id: number }[]
    return rows.map((row) => ({ fromSlug: row.from_slug, toSlug: row.to_slug, postId: Number(row.post_id) }))
  } catch (error) {
    if (isMissingTable(error)) return null
    throw error
  }
}
