import {
  extractArticle,
  normalizeUrl,
  USER_AGENT,
  describeError,
  parseFeed,
  type ArticleContent,
  type FetchResult,
  type FeedItem,
} from "./ann"

/**
 * Anime Corner reader.
 *
 * The feed is ordinary WordPress RSS, so the RSS reader in ./ann already parses
 * it; what is specific to this publisher is the article page and the way it
 * classifies its own posts.
 *
 * Everything here is defensive like the ANN reader: the cron must never throw
 * because a publisher changed its markup, rate-limited us, or timed out.
 */

export const ANIME_CORNER_SITE = "https://animecorner.me"
export const ANIME_CORNER_FEED_URL = "https://animecorner.me/feed/"

const FEED_TIMEOUT_MS = 15_000
const ARTICLE_TIMEOUT_MS = 15_000

/**
 * WordPress puts the copy in `.entry-content`. `article` is the fallback, but
 * it also carries the author box and the related-posts strip, so it is only
 * used when the primary container is missing.
 */
const ARTICLE_CONTAINERS = ["div.entry-content", ".entry-content", "article", "main"]

/**
 * Categories that are not news. "Rankings" is the weekly community vote and
 * "Anime of the Week" is its companion post; both are tallies rather than
 * reports, and the rankings body is mostly a table.
 */
export const ANIME_CORNER_NOT_NEWS_TOPICS = [
  "rankings",
  "anime of the week",
  "editorial",
  "editorials",
  "review",
  "reviews",
  "featured",
  "giveaway",
  "poll",
  "quiz",
] as const

/** The whole site is anime coverage, so topic relevance is only used to filter. */
export function isAnimeCornerNews(item: Pick<FeedItem, "topics">): boolean {
  const topics = item.topics.map((topic) => topic.trim().toLowerCase()).filter(Boolean)
  if (!topics.length) return true
  return !topics.some((topic) => (ANIME_CORNER_NOT_NEWS_TOPICS as readonly string[]).includes(topic))
}

/** Pure RSS → FeedItem[] parser. Reuses the shared reader, which is generic RSS. */
export function parseAnimeCornerFeed(xml: string): FetchResult<{ items: FeedItem[] }> {
  return parseFeed(xml)
}

/** Fetch + parse the Anime Corner feed. Never throws. */
export async function fetchAnimeCornerFeed(
  feedUrl = ANIME_CORNER_FEED_URL,
): Promise<FetchResult<{ items: FeedItem[] }>> {
  let response: Response
  try {
    response = await fetch(feedUrl, {
      headers: { "User-Agent": USER_AGENT, Accept: "application/rss+xml, application/xml, text/xml;q=0.9, */*;q=0.5" },
      cache: "no-store",
      signal: AbortSignal.timeout(FEED_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, error: `feed_fetch_failed: ${describeError(error)}` }
  }

  if (!response.ok) return { ok: false, error: `feed_http_${response.status}` }

  let xml: string
  try {
    xml = await response.text()
  } catch (error) {
    return { ok: false, error: `feed_read_failed: ${describeError(error)}` }
  }

  return parseAnimeCornerFeed(xml)
}

/**
 * Pure HTML → article text extractor (unit tested).
 *
 * The body is `.entry-content`; pictures are lazy (`data-src`, `src` is a
 * `data:` placeholder) and a video is a wrapper page with the YouTube id in
 * `?yt_embed=`. Both are handled by the shared extractor once it is told which
 * container to read and which origin relative URLs belong to.
 */
export function extractAnimeCornerArticle(html: string, url: string): FetchResult<ArticleContent> {
  if (!html || html.trim().length === 0) return { ok: false, error: "empty_article_html" }

  const result = extractArticle(html, url, { containers: ARTICLE_CONTAINERS, origin: ANIME_CORNER_SITE })
  if (!result.ok) return result
  return { ok: true, data: { ...result.data, title: cleanAnimeCornerTitle(result.data.title) } }
}

/**
 * Anime Corner puts its own name in `og:title` and in the document title
 * ("… Key Visual - Anime Corner") but not in the `<h1>`. The shared extractor
 * prefers `og:title` because ANN's `<h1>` carries a section prefix, so the
 * publisher's name is stripped here instead.
 */
const SITE_SUFFIX = /\s+[-\u2013\u2014|]\s+Anime\s*Corner\s*$/i

export function cleanAnimeCornerTitle(title: string | null): string | null {
  if (!title) return null
  const stripped = title.replace(SITE_SUFFIX, "").trim()
  return stripped || title
}

/** Fetch an Anime Corner article page and extract body text + og:image. Never throws. */
export async function fetchAnimeCornerArticle(url: string): Promise<FetchResult<ArticleContent>> {
  const target = normalizeUrl(url, ANIME_CORNER_SITE)
  if (!target) return { ok: false, error: "invalid_article_url" }

  let response: Response
  try {
    response = await fetch(target, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
      cache: "no-store",
      signal: AbortSignal.timeout(ARTICLE_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, error: `article_fetch_failed: ${describeError(error)}` }
  }

  if (!response.ok) return { ok: false, error: `article_http_${response.status}` }

  const contentType = response.headers.get("content-type") ?? ""
  if (contentType && !contentType.includes("html")) {
    return { ok: false, error: `article_unexpected_content_type: ${contentType}` }
  }

  let html: string
  try {
    html = await response.text()
  } catch (error) {
    return { ok: false, error: `article_read_failed: ${describeError(error)}` }
  }

  return extractAnimeCornerArticle(html, target)
}

/** True when the URL belongs to Anime Corner (used to route article fetches). */
export function isAnimeCornerUrl(url: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, "")
    return host === "animecorner.me"
  } catch {
    return false
  }
}
