/**
 * Public author reads.
 *
 * Only what an author page and the sitemap need, and only for contributors who
 * are not banned or suspended. Nothing here exposes an email address.
 */

import { sql } from "@/lib/db"

export type PublicAuthor = {
  id: number
  display_name: string
  slug: string
  bio: string | null
  avatar_url: string | null
  links: { url: string; label: string }[] | null
  country: string | null
  status: "active" | "suspended" | "banned"
}

export async function getPublicAuthorBySlug(slug: string): Promise<PublicAuthor | null> {
  const rows = (await sql`
    SELECT id, display_name, slug, bio, avatar_url, links, country, status
      FROM contributors
     WHERE slug = ${slug}
     LIMIT 1
  `) as unknown as PublicAuthor[]
  const author = rows[0]
  if (!author) return null
  // A banned or suspended contributor's page is a 404. Their already-published
  // posts stay online; an admin unpublishes those separately.
  if (author.status !== "active") return null
  return author
}

/** Authors with at least one published post, for the sitemap. */
export async function listAuthorsWithPosts(): Promise<{ slug: string }[]> {
  const rows = (await sql`
    SELECT c.slug
      FROM contributors c
     WHERE c.status = 'active'
       AND EXISTS (SELECT 1 FROM posts p
                 WHERE p.contributor_id = c.id
                   AND p.published_at <= NOW()
                   AND p.archived_at IS NULL)
     ORDER BY c.slug
  `) as unknown as { slug: string }[]
  return rows
}
