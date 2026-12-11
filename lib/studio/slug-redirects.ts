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

// ---------------------------------------------------------------------------
// Admin management (Prompt 53, 1.2)
// ---------------------------------------------------------------------------

export type RedirectRow = {
  fromSlug: string
  toSlug: string
  postId: number | null
  /** The target post's title, when the target still exists. */
  targetTitle: string | null
  targetMissing: boolean
  /** True when a published post still lives at `from_slug`. */
  shadowsLivePost: boolean
  createdAt: string | null
}

/** A slug we are willing to store: lowercase words joined by single dashes. */
export function normaliseSlugInput(raw: string): string | null {
  const slug = raw
    .trim()
    .toLowerCase()
    .replace(/^\/+|\/+$/g, "")
    .replace(/[^a-z0-9-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
  if (!slug || slug.length > 120) return null
  return slug
}

export type RedirectListOptions = { query?: string; limit?: number }

/**
 * Every redirect, with enough context to judge it: does the target still
 * exist, and does a published post now sit at the old slug (which would mean
 * the redirect never fires).
 *
 * `null` means the table is not there yet.
 */
export async function listRedirectRows(options: RedirectListOptions = {}): Promise<RedirectRow[] | null> {
  const query = (options.query ?? "").trim()
  const limit = Math.min(Math.max(options.limit ?? 200, 1), 500)
  try {
    const rows = (await sql`
      SELECT r.from_slug, r.to_slug, r.post_id, r.created_at,
             p.title AS target_title,
             EXISTS (SELECT 1 FROM posts live WHERE live.slug = r.from_slug) AS shadows
        FROM studio_slug_redirects r
        LEFT JOIN posts p ON p.id = r.post_id
       WHERE (${query === "" ? null : `%${query}%`}::text IS NULL
              OR r.from_slug ILIKE ${`%${query}%`}
              OR r.to_slug ILIKE ${`%${query}%`}
              OR p.title ILIKE ${`%${query}%`})
       ORDER BY r.created_at DESC NULLS LAST
       LIMIT ${limit}
    `) as Record<string, unknown>[]
    return rows.map((row) => ({
      fromSlug: String(row.from_slug),
      toSlug: String(row.to_slug),
      postId: row.post_id == null ? null : Number(row.post_id),
      targetTitle: row.target_title == null ? null : String(row.target_title),
      targetMissing: row.target_title == null,
      shadowsLivePost: Boolean(row.shadows),
      createdAt: row.created_at == null ? null : String(row.created_at),
    }))
  } catch (error) {
    if (isMissingTable(error)) return null
    throw error
  }
}

export async function deleteSlugRedirect(fromSlug: string): Promise<boolean> {
  const slug = normaliseSlugInput(fromSlug)
  if (!slug) return false
  try {
    await sql`DELETE FROM studio_slug_redirects WHERE from_slug = ${slug}`
    return true
  } catch (error) {
    if (isMissingTable(error)) return false
    throw error
  }
}

export type ManualRedirectResult =
  | { ok: true; fromSlug: string; toSlug: string }
  | { ok: false; error: string }

/**
 * Adds a redirect by hand.
 *
 * Refused when it would loop (a -> b -> a), when it would chain (a -> b where b
 * is itself a redirect, which the reader would then follow twice), or when the
 * target post does not exist. A redirect that shadows a live post is allowed
 * but the screen warns about it: the post wins, so the redirect does nothing.
 */
export async function addManualRedirect(input: { fromSlug: string; toSlug?: string; postId?: number }): Promise<ManualRedirectResult> {
  const fromSlug = normaliseSlugInput(input.fromSlug)
  if (!fromSlug) return { ok: false, error: "That is not a usable slug." }

  let toSlug: string | null = input.toSlug ? normaliseSlugInput(input.toSlug) : null
  let postId: number | null = Number.isInteger(input.postId) && (input.postId ?? 0) > 0 ? Number(input.postId) : null

  try {
    // The target must be a real post. A redirect to nowhere is a 404 with extra steps.
    if (postId === null) {
      if (!toSlug) return { ok: false, error: "Choose the post this redirect should point at." }
      const target = (await sql`SELECT id, slug FROM posts WHERE slug = ${toSlug} LIMIT 1`) as { id: number; slug: string }[]
      if (!target[0]) return { ok: false, error: "No published post has that slug." }
      postId = Number(target[0].id)
      toSlug = target[0].slug
    } else {
      const target = (await sql`SELECT id, slug FROM posts WHERE id = ${postId} LIMIT 1`) as { id: number; slug: string }[]
      if (!target[0]) return { ok: false, error: "That post does not exist." }
      toSlug = target[0].slug
    }

    if (toSlug === fromSlug) return { ok: false, error: "A redirect cannot point at itself." }

    // No chains: the destination must not itself be a redirect source.
    const chain = (await sql`
      SELECT from_slug FROM studio_slug_redirects WHERE from_slug = ${toSlug} LIMIT 1
    `) as { from_slug: string }[]
    if (chain.length > 0) {
      return { ok: false, error: `${toSlug} is itself a redirect. Point this one at the final destination instead.` }
    }

    // No loops: walking forward from the target must never come back to `from`.
    let cursor: string | null = toSlug
    for (let hop = 0; hop < 5 && cursor; hop += 1) {
      const next = (await sql`
        SELECT to_slug FROM studio_slug_redirects WHERE from_slug = ${cursor} LIMIT 1
      `) as { to_slug: string }[]
      cursor = next[0]?.to_slug ?? null
      if (cursor === fromSlug) return { ok: false, error: "That would create a loop between the two slugs." }
    }

    await sql`
      INSERT INTO studio_slug_redirects (from_slug, to_slug, post_id)
      VALUES (${fromSlug}, ${toSlug}, ${postId})
      ON CONFLICT (from_slug) DO UPDATE
        SET to_slug = EXCLUDED.to_slug, post_id = EXCLUDED.post_id
    `
    return { ok: true, fromSlug, toSlug: toSlug as string }
  } catch (error) {
    if (isMissingTable(error)) return { ok: false, error: "The redirect table is not installed yet. Run docs/sql/studio-52.sql." }
    throw error
  }
}
