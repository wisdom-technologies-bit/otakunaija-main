import { describe, expect, it, vi } from "vitest"
import type { FeedItem } from "./ann"
import {
  DEFAULT_STALE_HOURS,
  MAX_STALE_HOURS,
  fetchFeedWithFallback,
  mergeItems,
  newestAgeHours,
  parseListing,
  readStaleHours,
} from "./ann-fallback"

/** Trimmed copy of the real ANN listing markup (`.herald.box` cards). */
const LISTING_HTML = `
<div class="mainfeed-section herald-boxes">
  <div class="herald box news t-news" data-topics="article244893 news manga">
    <div class="category-line news t-news"></div>
    <div class="thumbnail lazyload" data-src="/thumbnails/crop348x200gB3/cms/interest.2/170833/81-jjkn6lml.jpg">
      <div class="overlay"><div class="category news t-news">news</div></div>
      <a href="/news/2026-12-18/im-in-love-with-the-villainess-manga-ends-in-january/.244893"></a>
    </div>
    <div class="wrap">
      <div>
        <h3><a href="/news/2026-12-18/im-in-love-with-the-villainess-manga-ends-in-january/.244893"><cite>I'm in Love with the Villainess</cite> Manga Ends in January</a></h3>
        <span class="time-posted"><time datetime="2026-12-18T08:15:00-05:00">08:15</time></span>
      </div>
    </div>
  </div>
  <div class="herald box news t-news" data-topics="article244977 anime games">
    <div class="thumbnail lazyload" data-src="/thumbnails/crop348x200gB3/cms/news.10/244977/cover.jpg"></div>
    <div class="wrap">
      <div>
        <h3><a href="/news/2026-12-18/kindergarten-wars-anime-debuts-on-april-10/.244977">Kindergarten Wars Anime Debuts on April 10</a></h3>
        <span class="time-posted"><time datetime="2026-12-18T05:57:00-05:00">05:57</time></span>
      </div>
    </div>
  </div>
  <div class="herald box news t-news" data-topics="article244893 news manga">
    <div class="wrap">
      <div>
        <h3><a href="/news/2026-12-18/im-in-love-with-the-villainess-manga-ends-in-january/.244893">Duplicate card</a></h3>
        <time datetime="2026-12-18T08:15:00-05:00">08:15</time>
      </div>
    </div>
  </div>
  <div class="herald box feature t-feature" data-topics="article244800 feature">
    <div class="wrap">
      <div>
        <h3><a href="/review/some-series/anime-series/.244800">A review, not news</a></h3>
        <time datetime="2026-12-18T04:00:00-05:00">04:00</time>
      </div>
    </div>
  </div>
  <div class="herald box news t-news" data-topics="article244900 anime">
    <div class="wrap">
      <div>
        <h3><a href="/news/2026-12-17/no-numeric-suffix">Story without a numeric path</a></h3>
        <time datetime="2026-12-17T22:00:00-05:00">22:00</time>
      </div>
    </div>
  </div>
</div>
`

function feedItem(guid: string, publishedAt: string | null, title = guid): FeedItem {
  return {
    guid,
    title,
    link: guid,
    description: "",
    publishedAt,
    topics: ["anime"],
    imageUrl: null,
  }
}

const NOW = new Date("2026-12-18T13:30:00.000Z")

describe("parseListing", () => {
  it("reads the cms id, title, link, topics, image and date from a card", () => {
    const result = parseListing(LISTING_HTML)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const first = result.data.items[0]
    expect(first.guid).toBe("https://www.animenewsnetwork.com/cms/.244893")
    expect(first.link).toBe(
      "https://www.animenewsnetwork.com/news/2026-12-18/im-in-love-with-the-villainess-manga-ends-in-january/.244893",
    )
    expect(first.title).toBe("I'm in Love with the Villainess Manga Ends in January")
    expect(first.topics).toEqual(["news", "manga"])
    expect(first.imageUrl).toBe(
      "https://www.animenewsnetwork.com/thumbnails/crop348x200gB3/cms/interest.2/170833/81-jjkn6lml.jpg",
    )
    expect(first.publishedAt).toBe("2026-12-18T13:15:00.000Z")
  })

  it("keeps one item per guid and skips cards that are not news", () => {
    const result = parseListing(LISTING_HTML)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const guids = result.data.items.map((item) => item.guid)
    expect(guids).toHaveLength(3)
    expect(new Set(guids).size).toBe(guids.length)
    expect(guids).not.toContain("https://www.animenewsnetwork.com/cms/.244800")
  })

  it("falls back to the data-topics cms id when the path has no numeric suffix", () => {
    const result = parseListing(LISTING_HTML)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const withoutSuffix = result.data.items.find((item) => item.link.endsWith("/no-numeric-suffix"))
    expect(withoutSuffix?.guid).toBe("https://www.animenewsnetwork.com/cms/.244900")
    expect(withoutSuffix?.topics).toEqual(["anime"])
  })

  it("rejects a document that is not a listing", () => {
    expect(parseListing("<html><body>nothing here</body></html>")).toEqual({
      ok: false,
      error: "listing_not_recognised",
    })
  })

  it("rejects a listing with no usable cards", () => {
    expect(parseListing('<div class="herald box"></div>')).toEqual({
      ok: false,
      error: "listing_has_no_items",
    })
  })
})

describe("newestAgeHours", () => {
  it("measures from the newest dated item", () => {
    const items = [
      feedItem("a", "2026-12-17T17:00:00.000Z"),
      feedItem("b", "2026-12-18T12:30:00.000Z"),
    ]
    expect(newestAgeHours(items, NOW)).toBeCloseTo(1, 5)
  })

  it("returns null when nothing carries a date", () => {
    expect(newestAgeHours([feedItem("a", null), feedItem("b", "not-a-date")], NOW)).toBeNull()
  })
})

describe("readStaleHours", () => {
  it("defaults when unset or invalid", () => {
    expect(readStaleHours(undefined)).toBe(DEFAULT_STALE_HOURS)
    expect(readStaleHours("")).toBe(DEFAULT_STALE_HOURS)
    expect(readStaleHours("soon")).toBe(DEFAULT_STALE_HOURS)
    expect(readStaleHours("0")).toBe(DEFAULT_STALE_HOURS)
  })

  it("reads and clamps a configured value", () => {
    expect(readStaleHours("6")).toBe(6)
    expect(readStaleHours("500")).toBe(MAX_STALE_HOURS)
  })
})

describe("mergeItems", () => {
  it("unions by guid, newest first, keeping the first copy", () => {
    const merged = mergeItems(
      [feedItem("new", "2026-12-18T12:00:00.000Z", "from listing"), feedItem("shared", "2026-12-18T10:00:00.000Z", "listing copy")],
      [feedItem("shared", "2026-12-18T10:00:00.000Z", "feed copy"), feedItem("old", "2026-12-17T09:00:00.000Z")],
    )
    expect(merged.map((item) => item.guid)).toEqual(["new", "shared", "old"])
    expect(merged.find((item) => item.guid === "shared")?.title).toBe("listing copy")
  })
})

describe("fetchFeedWithFallback", () => {
  const freshFeed = { ok: true as const, data: { items: [feedItem("a", "2026-12-18T12:45:00.000Z")] } }
  const staleFeed = {
    ok: true as const,
    data: { items: [feedItem("a", "2026-12-17T17:00:00.000Z"), feedItem("b", "2026-12-17T16:00:00.000Z")] },
  }
  const listing = {
    ok: true as const,
    data: {
      items: [
        feedItem("a", "2026-12-17T17:00:00.000Z"),
        feedItem("c", "2026-12-18T13:15:00.000Z"),
        feedItem("d", "2026-12-18T11:10:00.000Z"),
      ],
    },
  }

  it("leaves a healthy feed alone and never reads the listing", async () => {
    const feedFn = vi.fn(async () => freshFeed)
    const listingFn = vi.fn(async () => listing)

    const result = await fetchFeedWithFallback(feedFn, listingFn, { now: NOW })

    expect(result).toEqual(freshFeed)
    expect(listingFn).not.toHaveBeenCalled()
  })

  it("reads the listing when the feed has gone quiet and merges both", async () => {
    const result = await fetchFeedWithFallback(async () => staleFeed, async () => listing, { now: NOW })

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.items.map((item) => item.guid)).toEqual(["c", "d", "a", "b"])
  })

  it("uses the listing when the feed errors", async () => {
    const result = await fetchFeedWithFallback(
      async () => ({ ok: false as const, error: "feed_http_500" }),
      async () => listing,
      { now: NOW },
    )

    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.items).toHaveLength(3)
  })

  it("keeps the feed error when the listing also fails", async () => {
    const result = await fetchFeedWithFallback(
      async () => ({ ok: false as const, error: "feed_http_500" }),
      async () => ({ ok: false as const, error: "listing_http_503" }),
      { now: NOW },
    )

    expect(result).toEqual({ ok: false, error: "feed_http_500" })
  })

  it("keeps the feed when the listing fails but the feed is merely stale", async () => {
    const result = await fetchFeedWithFallback(
      async () => staleFeed,
      async () => ({ ok: false as const, error: "listing_http_503" }),
      { now: NOW },
    )

    expect(result).toEqual(staleFeed)
  })

  it("probes the listing when the feed carries no dates at all", async () => {
    const listingFn = vi.fn(async () => listing)
    const result = await fetchFeedWithFallback(
      async () => ({ ok: true as const, data: { items: [feedItem("x", null)] } }),
      listingFn,
      { now: NOW },
    )

    expect(listingFn).toHaveBeenCalledTimes(1)
    expect(result.ok).toBe(true)
  })
})
