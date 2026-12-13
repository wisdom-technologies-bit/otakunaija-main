import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { sql } from "./db"
import { getTrendingPosts as getScoredTrendingPosts } from "./trending"
import { formatReleaseDate } from './format-date'

const BLOG_DYNAMIC =
  process.env.BLOG_RENDER_MODE === "dynamic"

// Post metadata and helpers live in lib/post-meta.ts (client-safe). Re-exported
// here so every existing server import from "@/lib/posts" keeps working.
export { CATEGORIES, BLOG_CATEGORIES, NEWS_CATEGORY, getCoverImage, formatRelativeTime } from "./post-meta"
export type { Post } from "./post-meta"
import { CATEGORIES, BLOG_CATEGORIES, NEWS_CATEGORY, getCoverImage, type Post } from "./post-meta"

const _getFeaturedPosts = cache(
  unstable_cache(
    async (limit: number): Promise<Post[]> => {
      const rows = await sql`
        SELECT * FROM posts
        WHERE featured = true
          AND published_at <= NOW() AND archived_at IS NULL
        ORDER BY published_at DESC
        LIMIT ${limit}
      `
      return rows as Post[]
    },
    ['featured-posts'],
    { revalidate: 3600, tags: ['blog-featured'] }
  )
)

export async function getFeaturedPosts(limit = 4): Promise<Post[]> {
  return _getFeaturedPosts(limit)
}

const _getTrendingPosts = cache(
  unstable_cache(
    async (limit: number): Promise<Post[]> => {
      const rows = await sql`
        SELECT * FROM posts
        WHERE trending = true
          AND published_at <= NOW() AND archived_at IS NULL
          AND published_at >= NOW() - INTERVAL '7 days'
        ORDER BY views DESC
        LIMIT ${limit}
      `
      return rows as Post[]
    },
    ['trending-posts'],
    { revalidate: 3600, tags: ['blog-trending'] }
  )
)

export async function getTrendingPosts(limit = 5): Promise<Post[]> {
  const ranked = await getScoredTrendingPosts(limit)
  return ranked as Post[]
}

const _getRecentPosts = cache(
  unstable_cache(
    async (limit: number, offset: number): Promise<Post[]> => {
      const rows = await sql`
        SELECT * FROM posts
        WHERE published_at <= NOW() AND archived_at IS NULL
        ORDER BY published_at DESC
        LIMIT ${limit}
        OFFSET ${offset}
      `
      return rows as Post[]
    },
    ['recent-posts'],
    { revalidate: 1800, tags: ['blog-recent'] }
  )
)

const _getNewsPosts = cache(
  unstable_cache(
    async (limit: number): Promise<Post[]> => {
      const rows = await sql`
        SELECT * FROM posts
        WHERE category = ${NEWS_CATEGORY}
          AND published_at <= NOW() AND archived_at IS NULL
        ORDER BY published_at DESC
        LIMIT ${limit}
      `
      return rows as Post[]
    },
    ['news-posts'],
    { revalidate: 900, tags: ['blog-news'] }
  )
)

/** Newest auto-published anime news posts (used by the home sidebar strip). */
export async function getNewsPosts(limit = 4): Promise<Post[]> {
  if (BLOG_DYNAMIC) {
    const rows = await sql`
      SELECT * FROM posts
      WHERE category = ${NEWS_CATEGORY}
        AND published_at <= NOW() AND archived_at IS NULL
      ORDER BY published_at DESC
      LIMIT ${limit}
    `
    return rows as Post[]
  }

  return _getNewsPosts(limit)
}

export async function getRecentPosts(limit = 6, offset = 0): Promise<Post[]> {
  if (BLOG_DYNAMIC) {
    const rows = await sql`
      SELECT *
      FROM posts
      ORDER BY published_at DESC
      LIMIT ${limit}
      OFFSET ${offset}
    `
    return rows as Post[]
  }

  return _getRecentPosts(limit, offset)
}

const _getAllPosts = cache(
  unstable_cache(
    async (category?: string, search?: string, limit = 10, offset = 0): Promise<Post[]> => {
      if (category && search) {
        const like = `%${search}%`
        const rows = await sql`
          SELECT * FROM posts
          WHERE category = ${category}
            AND published_at <= NOW() AND archived_at IS NULL
            AND (title ILIKE ${like} OR excerpt ILIKE ${like})
        ORDER BY published_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
        return rows as Post[]
      }

      if (category) {
        const rows = await sql`
          SELECT * FROM posts
          WHERE category = ${category}
          AND published_at <= NOW() AND archived_at IS NULL
        ORDER BY published_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
        return rows as Post[]
      }

      if (search) {
        const like = `%${search}%`
        const rows = await sql`
          SELECT * FROM posts
          WHERE published_at <= NOW() AND archived_at IS NULL
            AND (title ILIKE ${like} OR excerpt ILIKE ${like})
        ORDER BY published_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
        return rows as Post[]
      }

      const rows = await sql`
        SELECT * FROM posts
        WHERE published_at <= NOW() AND archived_at IS NULL
        ORDER BY published_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
      return rows as Post[]
    },
    ['all-posts'],
    { revalidate: 1800, tags: ['blog-all'] }
  )
)

export async function getAllPosts(options?: { category?: string; search?: string; limit?: number; offset?: number }): Promise<Post[]> {
  const { category, search, limit = 10, offset = 0 } = options ?? {}
  return _getAllPosts(category, search, limit, offset)
}

const _getPostBySlug = cache(
  unstable_cache(
    async (slug: string): Promise<Post | null> => {
      const rows = await sql`SELECT * FROM posts WHERE slug = ${slug} LIMIT 1`
      return (rows[0] as Post) ?? null
    },
    ['post-by-slug'],
    { revalidate: 3600, tags: ['blog-post'] }
  )
)

export async function getPostBySlug(slug: string): Promise<Post | null> {
  if (BLOG_DYNAMIC) {
    const rows = await sql`
      SELECT *
      FROM posts
      WHERE slug = ${slug}
      LIMIT 1
    `

    return (rows[0] as Post) ?? null
  }

  return _getPostBySlug(slug)
}

const _getRelatedPosts = cache(
  unstable_cache(
    async (slug: string, category: string, limit: number): Promise<Post[]> => {
      const rows = await sql`
        SELECT * FROM posts
        WHERE category = ${category} AND slug <> ${slug}
          AND published_at <= NOW() AND archived_at IS NULL
        ORDER BY published_at DESC
        LIMIT ${limit}
      `
      return rows as Post[]
    },
    ['related-posts'],
    { revalidate: 3600, tags: ['blog-all'] }
  )
)

export async function getRelatedPosts(slug: string, category: string, limit = 3): Promise<Post[]> {
  return _getRelatedPosts(slug, category, limit)
}

export async function incrementPostViews(slug: string): Promise<void> {
  await sql`UPDATE posts SET views = views + 1 WHERE slug = ${slug}`
}

const _getAllSlugs = cache(
  unstable_cache(
    async (): Promise<{ slug: string; published_at: string }[]> => {
      // The sitemap is a public surface: a scheduled post must not be listed
      // before its time, and an archived one must drop out.
      const rows = await sql`SELECT slug, published_at FROM posts
        WHERE published_at <= NOW() AND archived_at IS NULL
        ORDER BY published_at DESC`
      return rows as { slug: string; published_at: string }[]
    },
    ['all-slugs'],
    { revalidate: 86400, tags: ['sitemap'] }
  )
)

export async function getAllSlugs(): Promise<{ slug: string; published_at: string }[]> {
  return _getAllSlugs()
}

export { formatDate } from "./post-meta"

