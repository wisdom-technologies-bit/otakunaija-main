import * as cheerio from "cheerio"
import {
  ANN_SITE,
  USER_AGENT,
  describeError,
  fetchFeed,
  normalizeUrl,
  type FeedItem,
  type FetchResult,
} from "./ann"

/**
 * Second opinion for the ANN RSS feed.
 *
 * On 17 Dec 2026 ANN's RSS endpoint started answering HTTP 500 at the origin
 * while their article pages kept working. Cloudflare kept serving the last good
 * copy as a stale cache, so `fetchFeed()` returned `ok: true` with a feed whose
 * newest item was hours old. The pipeline believed it, published nothing, and
 * reported success: a broken feed was indistinguishable from a quiet news day.
 *
 * This module reads ANN's public news listing instead. It is the same publisher,
 * the same articles and the same CMS ids, so a listing item produces the exact
 * guid the RSS feed would have produced and nothing is queued twice.
 *
 * Nothing here throws: failures are returned as data, like `lib/news/ann.ts`.
 */

export const ANN_LISTING_URL = `${ANN_SITE}/news/`

/** A feed whose newest item is older than this is treated as suspect. */
export const DEFAULT_STALE_HOURS = 3
/** Nothing needs to look further back than the pipeline's own 72h window. */
export const MAX_STALE_HOURS = 72

const LISTING_TIMEOUT_MS = 15_000

/** `article244893` is the cms id ANN prints on every listing card. */
const CMS_TOPIC = /^article(\d+)$/i
/** The same id is the last segment of the article path: `.../.244893`. */
const CMS_SUFFIX = /\.(\d+)(?:[?#].*)?$/

function cleanText(input: string): string {
  return input.replace(/\s+/g, " ").trim()
}

function isoOrNull(input: string | null | undefined): string | null {
  if (!input) return null
  const date = new Date(input)
  if (Number.isNaN(date.getTime())) return null
  return date.toISOString()
}

/**
 * Pure listing → FeedItem[] parser (unit tested). Returns `ok: false` when the
 * document is not an ANN listing or carries no article cards.
 */
export function parseListing(html: string): FetchResult<{ items: FeedItem[] }> {
  if (!html || !html.includes("herald")) {
    return { ok: false, error: "listing_not_recognised" }
  }

  const $ = cheerio.load(html)
  const items: FeedItem[] = []
  const seen = new Set<string>()

  $(".herald.box").each((_index, element) => {
    const card = $(element)
    const anchor = card.find("h3 a").first()
    const link = normalizeUrl(anchor.attr("href") ?? null)
    const title = cleanText(anchor.text())
    if (!link || !title) return

    // Only articles: the listing page also carries cards that are not /news/.
    if (!link.includes("/news/")) return

    const rawTopics = (card.attr("data-topics") ?? "")
      .split(/\s+/)
      .map((topic) => topic.trim().toLowerCase())
      .filter(Boolean)

    const fromPath = CMS_SUFFIX.exec(link)?.[1] ?? null
    const fromTopic = rawTopics.map((topic) => CMS_TOPIC.exec(topic)?.[1]).find(Boolean) ?? null
    const cmsId = fromPath ?? fromTopic
    // The cms id is metadata, not a topic.
    const topics = rawTopics.filter((topic) => !CMS_TOPIC.test(topic))

    // The RSS <guid> is `https://www.animenewsnetwork.com/cms/.<id>`; matching it
    // exactly is what keeps an item from being queued twice across channels.
    const guid = cmsId ? `${ANN_SITE}/cms/.${cmsId}` : link
    if (seen.has(guid)) return
    seen.add(guid)

    const thumbnail = card.find(".thumbnail").first()
    const image = card.find("img").first()
    const imageUrl = normalizeUrl(
      thumbnail.attr("data-src") ??
        thumbnail.attr("src") ??
        image.attr("data-src") ??
        image.attr("src") ??
        null,
    )

    items.push({
      guid,
      title,
      link,
      // The listing has no standfirst. Article text is fetched per item anyway,
      // so an empty description changes nothing downstream.
      description: "",
      publishedAt: isoOrNull(card.find("time").first().attr("datetime")),
      topics,
      imageUrl,
    })
  })

  if (!items.length) return { ok: false, error: "listing_has_no_items" }
  return { ok: true, data: { items } }
}

/** Fetch + parse ANN's news listing. Never throws. */
export async function fetchListing(listingUrl = ANN_LISTING_URL): Promise<FetchResult<{ items: FeedItem[] }>> {
  let response: Response
  try {
    response = await fetch(listingUrl, {
      headers: { "User-Agent": USER_AGENT, Accept: "text/html,application/xhtml+xml" },
      cache: "no-store",
      signal: AbortSignal.timeout(LISTING_TIMEOUT_MS),
    })
  } catch (error) {
    return { ok: false, error: `listing_fetch_failed: ${describeError(error)}` }
  }

  if (!response.ok) return { ok: false, error: `listing_http_${response.status}` }

  let html: string
  try {
    html = await response.text()
  } catch (error) {
    return { ok: false, error: `listing_read_failed: ${describeError(error)}` }
  }

  return parseListing(html)
}

/** Age in hours of the newest dated item, or null when none carried a date. */
export function newestAgeHours(items: FeedItem[], now: Date): number | null {
  let newest: number | null = null
  for (const item of items) {
    if (!item.publishedAt) continue
    const time = Date.parse(item.publishedAt)
    if (Number.isNaN(time)) continue
    if (newest === null || time > newest) newest = time
  }
  if (newest === null) return null
  return (now.getTime() - newest) / 3_600_000
}

/** `NEWS_FEED_STALE_HOURS`, defaulting to 3 and clamped to 1…72. */
export function readStaleHours(raw: string | undefined = process.env.NEWS_FEED_STALE_HOURS): number {
  const parsed = Number.parseInt(String(raw ?? ""), 10)
  if (!Number.isFinite(parsed) || parsed < 1) return DEFAULT_STALE_HOURS
  return Math.min(MAX_STALE_HOURS, parsed)
}

function compareByPublishedDesc(a: FeedItem, b: FeedItem): number {
  const left = a.publishedAt ? Date.parse(a.publishedAt) : Number.NaN
  const right = b.publishedAt ? Date.parse(b.publishedAt) : Number.NaN
  const leftValue = Number.isNaN(left) ? Number.NEGATIVE_INFINITY : left
  const rightValue = Number.isNaN(right) ? Number.NEGATIVE_INFINITY : right
  return rightValue - leftValue
}

/** Union by guid, newest first. The first copy of a guid wins. */
export function mergeItems(...lists: FeedItem[][]): FeedItem[] {
  const byGuid = new Map<string, FeedItem>()
  for (const list of lists) {
    for (const item of list) {
      if (!byGuid.has(item.guid)) byGuid.set(item.guid, item)
    }
  }
  return [...byGuid.values()].sort(compareByPublishedDesc)
}

export type FeedChannel = () => Promise<FetchResult<{ items: FeedItem[] }>>

export type FallbackOptions = {
  now?: Date
  staleHours?: number
}

/**
 * The feed, with the listing as a second opinion.
 *
 * A feed whose newest item is inside the window is returned untouched, so a
 * healthy run behaves exactly as it did before. Only a feed that errored, came
 * back empty, or has gone quiet past `staleHours` triggers the listing read.
 */
export async function fetchFeedWithFallback(
  feed: FeedChannel = fetchFeed,
  listing: FeedChannel = fetchListing,
  options: FallbackOptions = {},
): Promise<FetchResult<{ items: FeedItem[] }>> {
  const now = options.now ?? new Date()
  const staleHours = options.staleHours ?? readStaleHours()

  const primary = await feed()

  if (primary.ok) {
    const age = newestAgeHours(primary.data.items, now)
    if (age !== null && age <= staleHours) return primary
  }

  const secondary = await listing()

  // No second opinion available: keep whatever the feed said, including its
  // error, so a broken feed is still reported as a broken feed.
  if (!secondary.ok) return primary
  // The feed told us nothing usable, so the listing stands alone.
  if (!primary.ok) return secondary

  return { ok: true, data: { items: mergeItems(secondary.data.items, primary.data.items) } }
}
