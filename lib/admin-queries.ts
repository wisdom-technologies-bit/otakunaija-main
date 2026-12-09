import { cache } from 'react'
import { sql } from "./db"
import type { Post } from "./posts"

export type AdminStats = {
  totalPosts: number
  totalViews: number
  totalSubscribers: number
  totalMessages: number
}

const _getAdminStats = cache(async (): Promise<AdminStats> => {
  const [postsRow] = (await sql`SELECT COUNT(*)::int AS c, COALESCE(SUM(views),0)::int AS v FROM posts`) as {
    c: number
    v: number
  }[]
  const [subsRow] = (await sql`SELECT COUNT(*)::int AS c FROM subscribers`) as { c: number }[]
  const [msgRow] = (await sql`SELECT COUNT(*)::int AS c FROM contact_messages`) as { c: number }[]
  return {
    totalPosts: postsRow?.c ?? 0,
    totalViews: postsRow?.v ?? 0,
    totalSubscribers: subsRow?.c ?? 0,
    totalMessages: msgRow?.c ?? 0,
  }
})

export async function getAdminStats(): Promise<AdminStats> {
  return _getAdminStats()
}

const _getAdminPosts = cache(async (): Promise<Post[]> => {
  const rows = await sql`SELECT * FROM posts ORDER BY published_at DESC`
  return rows as Post[]
})

export async function getAdminPosts(): Promise<Post[]> {
  return _getAdminPosts()
}

const _getAdminPostById = cache(async (id: number): Promise<Post | null> => {
  const rows = await sql`SELECT * FROM posts WHERE id = ${id} LIMIT 1`
  return (rows[0] as Post) ?? null
})

export async function getAdminPostById(id: number): Promise<Post | null> {
  return _getAdminPostById(id)
}

export type Subscriber = { id: number; email: string; subscribed_at: string }

const _getAllSubscribers = cache(async (): Promise<Subscriber[]> => {
  const rows = await sql`SELECT * FROM subscribers ORDER BY subscribed_at DESC`
  return rows as Subscriber[]
})

export async function getAllSubscribers(): Promise<Subscriber[]> {
  return _getAllSubscribers()
}

export type ContactMessage = {
  id: number
  name: string
  email: string
  subject: string | null
  message: string
  created_at: string
}

const _getAllMessages = cache(async (): Promise<ContactMessage[]> => {
  const rows = await sql`SELECT * FROM contact_messages ORDER BY created_at DESC`
  return rows as ContactMessage[]
})

export async function getAllMessages(): Promise<ContactMessage[]> {
  return _getAllMessages()
}

function slugify(input: string): string {
  return input
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 200)
}

export async function ensureUniqueSlug(base: string, excludeId?: number): Promise<string> {
  let slug = slugify(base) || `post-${Date.now()}`
  let n = 1
  while (true) {
    const rows = (excludeId
      ? await sql`SELECT id FROM posts WHERE slug = ${slug} AND id <> ${excludeId} LIMIT 1`
      : await sql`SELECT id FROM posts WHERE slug = ${slug} LIMIT 1`) as { id: number }[]
    if (rows.length === 0) return slug
    n += 1
    slug = `${slugify(base)}-${n}`
  }
}

export type CreatePostInput = {
  title: string
  excerpt: string
  content: string
  category: string
  cover_image?: string | null
  author?: string
  tags?: string[]
  featured?: boolean
  trending?: boolean
  read_time?: number
  slug?: string
  /**
   * Canonical studio JSON. Written only by the studio editor; the classic
   * editor leaves it untouched so a markdown-only post keeps rendering through
   * the legacy path.
   */
  content_json?: unknown
  /** Set only when the studio is explicitly writing the canonical doc. */
  writeContentJson?: boolean
}

export async function createPost(input: CreatePostInput): Promise<Post> {
  const slug = await ensureUniqueSlug(input.slug || input.title)
  const tags = input.tags ?? []
  const rows = await sql`
    INSERT INTO posts (slug, title, excerpt, content, cover_image, category, author, tags, featured, trending, read_time, content_json)
    VALUES (
      ${slug},
      ${input.title},
      ${input.excerpt},
      ${input.content},
      ${input.cover_image ?? null},
      ${input.category},
      ${input.author ?? "OtakuNaija Team"},
      ${tags},
      ${input.featured ?? false},
      ${input.trending ?? false},
      ${input.read_time ?? 5},
      ${input.writeContentJson && input.content_json != null ? JSON.stringify(input.content_json) : null}::jsonb
    )
    RETURNING *
  `
  return rows[0] as Post
}

export type UpdatePostInput = CreatePostInput & { id: number }

export async function updatePost(input: UpdatePostInput): Promise<Post> {
  const slug = input.slug ? await ensureUniqueSlug(input.slug, input.id) : undefined
  const tags = input.tags ?? []
  const json = input.writeContentJson && input.content_json != null ? JSON.stringify(input.content_json) : null
  const rows = slug
    ? await sql`
        UPDATE posts SET
          slug = ${slug},
          title = ${input.title},
          excerpt = ${input.excerpt},
          content = ${input.content},
          cover_image = ${input.cover_image ?? null},
          category = ${input.category},
          author = ${input.author ?? "OtakuNaija Team"},
          tags = ${tags},
          featured = ${input.featured ?? false},
          trending = ${input.trending ?? false},
          read_time = ${input.read_time ?? 5},
          content_json = COALESCE(${json}::jsonb, content_json)
        WHERE id = ${input.id}
        RETURNING *
      `
    : await sql`
        UPDATE posts SET
          title = ${input.title},
          excerpt = ${input.excerpt},
          content = ${input.content},
          cover_image = ${input.cover_image ?? null},
          category = ${input.category},
          author = ${input.author ?? "OtakuNaija Team"},
          tags = ${tags},
          featured = ${input.featured ?? false},
          trending = ${input.trending ?? false},
          read_time = ${input.read_time ?? 5},
          content_json = COALESCE(${json}::jsonb, content_json)
        WHERE id = ${input.id}
        RETURNING *
      `
  return rows[0] as Post
}

export async function deletePost(id: number): Promise<void> {
  await sql`DELETE FROM posts WHERE id = ${id}`
}

/**
 * The posts an editor can pick from, for a redirect target or a series link.
 * Newest first, capped. Titles and slugs only: this feeds a <select>.
 */
export async function listPostChoices(limit = 200): Promise<{ id: number; slug: string; title: string }[]> {
  const rows = (await sql`
    SELECT id, slug, title FROM posts ORDER BY published_at DESC NULLS LAST LIMIT ${Math.min(Math.max(limit, 1), 500)}
  `) as { id: number; slug: string; title: string }[]
  return rows.map((row) => ({ id: Number(row.id), slug: String(row.slug), title: String(row.title) }))
}
