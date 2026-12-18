import { fetchArticle, type ArticleContent, type FeedItem, type FetchResult } from "./ann"
import { fetchFeedWithFallback } from "./ann-fallback"
import {
  fetchAnimeCornerArticle,
  fetchAnimeCornerFeed,
  isAnimeCornerNews,
  isAnimeCornerUrl,
} from "./animecorner"
import { isAnimeRelated, isNewsUrl } from "./filters"

/**
 * The publications OtakuNaija publishes news from.
 *
 * One source is a feed plus the rules for reading its articles and for deciding
 * what on that feed counts as news. Everything downstream (queueing, rewriting,
 * publishing) is source-agnostic: a row carries `source_name` and the article
 * fetcher routes by URL, so adding a publication means adding an entry here.
 */

export type SourceId = "ann" | "animecorner"

export type FeedSource = {
  id: SourceId
  /** Stored on the post and the queue row, and shown to readers. */
  name: string
  /** Short label for run logs. */
  shortName: string
  feed: () => Promise<FetchResult<{ items: FeedItem[] }>>
  article: (url: string) => Promise<FetchResult<ArticleContent>>
  /** Whether an item is news rather than an editorial, a ranking or a review. */
  isNews: (item: FeedItem) => boolean
  /** Whether an item is anime/manga coverage at all. */
  isOnTopic: (item: FeedItem) => boolean
}

export const FEED_SOURCES: Record<SourceId, FeedSource> = {
  ann: {
    id: "ann",
    name: "Anime News Network",
    shortName: "ANN",
    feed: () => fetchFeedWithFallback(),
    article: fetchArticle,
    isNews: (item) => isNewsUrl(item.link),
    isOnTopic: (item) => isAnimeRelated(item),
  },
  animecorner: {
    id: "animecorner",
    name: "Anime Corner",
    shortName: "AC",
    feed: fetchAnimeCornerFeed,
    article: fetchAnimeCornerArticle,
    // Anime Corner publishes reviews, editorials and the weekly community
    // rankings alongside news; its categories are how we tell them apart.
    isNews: (item) => isAnimeCornerNews(item),
    // The whole publication is anime coverage, so there is no off-topic lane
    // to filter: a games or merchandise story there is still anime news.
    isOnTopic: () => true,
  },
}

export const DEFAULT_SOURCE_IDS: SourceId[] = ["ann", "animecorner"]

function isSourceId(value: string): value is SourceId {
  return Object.prototype.hasOwnProperty.call(FEED_SOURCES, value)
}

/**
 * `NEWS_SOURCES=ann,animecorner` (the default). Unknown names are ignored and
 * an empty or unreadable value falls back to the default set, so a typo cannot
 * silently switch every source off.
 */
export function readSourceIds(raw: string | undefined = process.env.NEWS_SOURCES): SourceId[] {
  const parsed = String(raw ?? "")
    .split(",")
    .map((entry) => entry.trim().toLowerCase())
    .filter((entry) => entry.length > 0)

  const ids: SourceId[] = []
  for (const entry of parsed) {
    if (isSourceId(entry) && !ids.includes(entry)) ids.push(entry)
  }
  return ids.length ? ids : [...DEFAULT_SOURCE_IDS]
}

/** Tags every item with the publication it came from. */
export function tagItems(items: FeedItem[], source: FeedSource): FeedItem[] {
  return items.map((item) => ({ ...item, source: { id: source.id, name: source.name } }))
}

/**
 * Round-robin merge, so a run with a small `NEWS_MAX_PER_RUN` takes from every
 * source instead of draining one before touching the next. Each list keeps its
 * own newest-first order. A guid seen twice is kept once.
 */
export function interleave(lists: FeedItem[][]): FeedItem[] {
  const merged: FeedItem[] = []
  const seen = new Set<string>()
  const longest = lists.reduce((max, list) => Math.max(max, list.length), 0)

  for (let index = 0; index < longest; index += 1) {
    for (const list of lists) {
      const item = list[index]
      if (!item || seen.has(item.guid)) continue
      seen.add(item.guid)
      merged.push(item)
    }
  }
  return merged
}

export type SourcesPayload = {
  items: FeedItem[]
  /** Per-source failures, so one broken publication cannot stop the run. */
  notes: string[]
}

/**
 * Fetches every enabled source and merges them. Never throws.
 *
 * One source failing is not a run failure: the others still publish, and the
 * note says which one was down. Only when every source fails is the result an
 * error, because then there is genuinely nothing to do.
 */
export async function fetchAllSources(
  ids: SourceId[] = readSourceIds(),
  registry: Record<SourceId, FeedSource> = FEED_SOURCES,
): Promise<FetchResult<SourcesPayload>> {
  const sources = ids.map((id) => registry[id]).filter(Boolean)
  const notes: string[] = []

  const runs = await Promise.all(
    sources.map(async (source) => {
      try {
        const result = await source.feed()
        return { source, result }
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        return { source, result: { ok: false as const, error: `feed_threw: ${message}` } }
      }
    }),
  )

  const lists: FeedItem[][] = []
  for (const { source, result } of runs) {
    if (!result.ok) {
      notes.push(`${source.shortName} feed failed: ${result.error}`)
      continue
    }
    lists.push(tagItems(result.data.items, source))
  }

  if (!lists.length) {
    const errors = runs.map(({ source, result }) => `${source.shortName}: ${result.ok ? "no items" : result.error}`)
    return { ok: false, error: `all_sources_failed: ${errors.join("; ") || "no sources enabled"}` }
  }

  const items = interleave(lists)
  if (!items.length) return { ok: false, error: "all_sources_empty" }

  return { ok: true, data: { items, notes } }
}

/** The source an item came from; untagged items (older fixtures, ANN-only runs) are ANN. */
export function sourceForItem(item: Pick<FeedItem, "source">): FeedSource {
  const id = item.source?.id
  if (id && isSourceId(id)) return FEED_SOURCES[id]
  return FEED_SOURCES.ann
}

/** The source a URL belongs to, used to route the article fetch. */
export function sourceForUrl(url: string): FeedSource {
  return isAnimeCornerUrl(url) ? FEED_SOURCES.animecorner : FEED_SOURCES.ann
}

/** Reads an article with whichever publication's extractor fits its URL. */
export function fetchArticleForUrl(url: string): Promise<FetchResult<ArticleContent>> {
  return sourceForUrl(url).article(url)
}

export function isNewsFor(item: FeedItem): boolean {
  return sourceForItem(item).isNews(item)
}

export function isOnTopicFor(item: FeedItem): boolean {
  return sourceForItem(item).isOnTopic(item)
}
