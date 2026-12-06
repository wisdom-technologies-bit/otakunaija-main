import { cache } from 'react'
import { unstable_cache } from 'next/cache'
import { sql } from "./db"
import { getTrendingPosts as getScoredTrendingPosts } from "./trending"
import { formatReleaseDate } from './format-date'

const BLOG_DYNAMIC =
  process.env.BLOG_RENDER_MODE === "dynamic"

export type Post = {
  id: number
  slug: string
  title: string
  excerpt: string
  content: string
  cover_image: string | null
  category: string
  author: string
  tags: string[] | null
  featured: boolean
  trending: boolean
  views: number
  read_time: number
  published_at: string
  created_at: string
  /** Set on auto-published news posts: where the report came from. */
  source_name?: string | null
  source_url?: string | null
  /** Set on posts published through the contributor program. */
  contributor_id?: number | null
  submission_id?: number | null
}

export const CATEGORIES = ["Shonen", "Romance", "Action", "Guides"] as const

/**
 * Categories offered as filters on /blog. Editorial categories keep the site
 * navigation tidy; "News" is added here so the automated news posts are
 * browsable without putting News in the main menu.
 */
export const BLOG_CATEGORIES = [...CATEGORIES, "News"] as const

export const NEWS_CATEGORY = "News"

export function getCoverImage(post: Pick<Post, "cover_image" | "title" | "category">, w = 900, h = 600) {
  if (post.cover_image && post.cover_image.trim().length > 0) {
    return post.cover_image
  }
  return `/placeholder.svg?height=${h}&width=${w}&query=${encodeURIComponent(`anime ${post.category} ${post.title}`)}`
}

const _getFeaturedPosts = cache(
  unstable_cache(
    async (limit: number): Promise<Post[]> => {
      const rows = await sql`
        SELECT * FROM posts
        WHERE featured = true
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
        ORDER BY published_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
        return rows as Post[]
      }

      if (search) {
        const like = `%${search}%`
        const rows = await sql`
          SELECT * FROM posts
          WHERE title ILIKE ${like} OR excerpt ILIKE ${like}
        ORDER BY published_at DESC
        LIMIT ${limit} OFFSET ${offset}
      `
        return rows as Post[]
      }

      const rows = await sql`
        SELECT * FROM posts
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
      const rows = await sql`SELECT slug, published_at FROM posts ORDER BY published_at DESC`
      return rows as { slug: string; published_at: string }[]
    },
    ['all-slugs'],
    { revalidate: 86400, tags: ['sitemap'] }
  )
)

export async function getAllSlugs(): Promise<{ slug: string; published_at: string }[]> {
  return _getAllSlugs()
}

export function formatDate(date: string | Date) {
  return formatReleaseDate(date)
}

export function formatRelativeTime(dateString: string): string {
  const then = new Date(dateString)
  if (Number.isNaN(then.getTime())) return ''

  const diffSec = Math.floor((Date.now() - then.getTime()) / 1000)
  if (diffSec < 0) return 'Upcoming'

  const diffMin = Math.floor(diffSec / 60)
  const diffHour = Math.floor(diffMin / 60)
  const diffDay = Math.floor(diffHour / 24)

  if (diffSec < 60) return `${diffSec}s ago`
  if (diffMin < 60) return `${diffMin}m ago`
  if (diffHour < 24) return `${diffHour}h ago`
  if (diffDay < 7) return `${diffDay}d ago`
  return formatDate(dateString)
}
