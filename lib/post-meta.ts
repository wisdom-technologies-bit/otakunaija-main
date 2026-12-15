/**
 * Client-safe post metadata.
 *
 * lib/posts.ts is a SERVER module: it imports lib/db and therefore the database
 * driver. Client components still need the Post type, the category list and the
 * cover-image helper, so those live here with zero server imports.
 *
 * lib/posts.ts re-exports everything in this file, so existing server imports
 * keep working unchanged. Client components must import from here.
 */
import { formatReleaseDate } from "@/lib/format-date"

export type Post = {
  id: number
  slug: string
  title: string
  excerpt: string
  content: string
  cover_image: string | null
  /** The cover's own alt text and credit (reader-54). Null keeps the old look. */
  cover_alt?: string | null
  cover_credit?: string | null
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
  /** Canonical ProseMirror doc for studio-authored posts. Null for old posts. */
  content_json?: unknown
  /**
   * In-body pictures and YouTube players for a rewritten news post, each one
   * tagged with the paragraph it follows. Null on every other post.
   */
  inline_media?: unknown
  /** Set on posts published through the contributor program. */
  contributor_id?: number | null
  submission_id?: number | null
  /** Reader overrides (reader-54). Null keeps today's title/excerpt behaviour. */
  seo_title?: string | null
  seo_description?: string | null
  /** Set only by substantive edits and corrections, never by a view count. */
  last_modified_at?: string | null
  /** While set and in the future, the article carries a "Breaking" badge. */
  breaking_until?: string | null
}

/**
 * Is the "Breaking" badge still live? (prompt 54 Part 4.5)
 *
 * `breaking_until` is set to six hours after a breaking publish, so the badge
 * expires on its own with no cron job to forget. A missing or unparseable value
 * is not breaking.
 */
export function isBreaking(until: string | null | undefined, now: number = Date.now()): boolean {
  if (!until) return false
  const at = new Date(until).getTime()
  return Number.isFinite(at) && at > now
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
