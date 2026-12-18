import { describe, expect, it } from "vitest"
import type { FeedItem } from "./ann"
import { selectFeedItems } from "./filters"
import {
  DEFAULT_SOURCE_IDS,
  FEED_SOURCES,
  fetchAllSources,
  interleave,
  isNewsFor,
  isOnTopicFor,
  readSourceIds,
  sourceForItem,
  sourceForUrl,
  tagItems,
  type FeedSource,
  type SourceId,
} from "./sources"

function item(guid: string, overrides: Partial<FeedItem> = {}): FeedItem {
  return {
    guid,
    title: `Story ${guid}`,
    link: `https://example.test/${guid}`,
    description: "",
    publishedAt: "2026-12-18T10:00:00.000Z",
    topics: ["Anime News"],
    imageUrl: null,
    ...overrides,
  }
}

function fakeSource(id: SourceId, name: string, items: FeedItem[], failing = false): FeedSource {
  return {
    id,
    name,
    shortName: id.toUpperCase(),
    feed: async () => (failing ? { ok: false, error: "feed_http_500" } : { ok: true, data: { items } }),
    article: async () => ({ ok: false, error: "not_used" }),
    isNews: () => true,
    isOnTopic: () => true,
  }
}

describe("readSourceIds", () => {
  it("defaults to every source", () => {
    expect(readSourceIds(undefined)).toEqual(DEFAULT_SOURCE_IDS)
    expect(readSourceIds("")).toEqual(DEFAULT_SOURCE_IDS)
    expect(readSourceIds("   ")).toEqual(DEFAULT_SOURCE_IDS)
  })

  it("reads a list, ignoring unknown names and repeats", () => {
    expect(readSourceIds("animecorner")).toEqual(["animecorner"])
    expect(readSourceIds("animecorner, ann")).toEqual(["animecorner", "ann"])
    expect(readSourceIds("ann,ann,animecorner")).toEqual(["ann", "animecorner"])
    expect(readSourceIds(" ANN , AnimeCorner ")).toEqual(["ann", "animecorner"])
  })

  it("falls back to the default set when nothing recognisable is named", () => {
    expect(readSourceIds("bogus")).toEqual(DEFAULT_SOURCE_IDS)
    expect(readSourceIds("bogus,alsobogus")).toEqual(DEFAULT_SOURCE_IDS)
  })
})

describe("tagItems", () => {
  it("stamps every item with its publication and changes nothing else", () => {
    const tagged = tagItems([item("a"), item("b")], FEED_SOURCES.animecorner)
    expect(tagged).toHaveLength(2)
    expect(tagged[0].source).toEqual({ id: "animecorner", name: "Anime Corner" })
    expect(tagged[0].guid).toBe("a")
    expect(tagged[1].title).toBe("Story b")
  })
})

describe("interleave", () => {
  it("takes one from each source in turn, keeping each source's order", () => {
    const merged = interleave([
      [item("ann-1"), item("ann-2"), item("ann-3")],
      [item("ac-1"), item("ac-2")],
    ])
    expect(merged.map((entry) => entry.guid)).toEqual(["ann-1", "ac-1", "ann-2", "ac-2", "ann-3"])
  })

  it("keeps a guid once even if two feeds repeat it", () => {
    const merged = interleave([[item("dup"), item("ann-2")], [item("dup")]])
    expect(merged.map((entry) => entry.guid)).toEqual(["dup", "ann-2"])
  })

  it("survives an empty source", () => {
    expect(interleave([[], [item("a")]]).map((entry) => entry.guid)).toEqual(["a"])
    expect(interleave([])).toEqual([])
  })
})

describe("fetchAllSources", () => {
  const registry: Record<SourceId, FeedSource> = {
    ann: fakeSource("ann", "Anime News Network", [item("ann-1")]),
    animecorner: fakeSource("animecorner", "Anime Corner", [item("ac-1")]),
  }

  it("merges every enabled source and tags each item", async () => {
    const result = await fetchAllSources(["ann", "animecorner"], registry)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.data.items.map((entry) => entry.guid)).toEqual(["ann-1", "ac-1"])
    expect(result.data.items[0].source?.name).toBe("Anime News Network")
    expect(result.data.items[1].source?.name).toBe("Anime Corner")
    expect(result.data.notes).toEqual([])
  })

  it("keeps publishing from the sources that answered when one is down", async () => {
    const withBroken: Record<SourceId, FeedSource> = {
      ann: fakeSource("ann", "Anime News Network", [], true),
      animecorner: fakeSource("animecorner", "Anime Corner", [item("ac-1")]),
    }
    const result = await fetchAllSources(["ann", "animecorner"], withBroken)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.data.items.map((entry) => entry.guid)).toEqual(["ac-1"])
    expect(result.data.notes).toEqual(["ANN feed failed: feed_http_500"])
  })

  it("reports an error only when every source failed", async () => {
    const allDown: Record<SourceId, FeedSource> = {
      ann: fakeSource("ann", "Anime News Network", [], true),
      animecorner: fakeSource("animecorner", "Anime Corner", [], true),
    }
    const result = await fetchAllSources(["ann", "animecorner"], allDown)
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.error).toContain("all_sources_failed")
    expect(result.error).toContain("ANN")
    expect(result.error).toContain("ANIMECORNER")
  })

  it("catches a feed that throws instead of failing the run", async () => {
    const throwing: Record<SourceId, FeedSource> = {
      ann: {
        ...fakeSource("ann", "Anime News Network", []),
        feed: async () => {
          throw new Error("socket hang up")
        },
      },
      animecorner: fakeSource("animecorner", "Anime Corner", [item("ac-1")]),
    }
    const result = await fetchAllSources(["ann", "animecorner"], throwing)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.data.notes?.[0]).toContain("feed_threw: socket hang up")
    expect(result.data.items).toHaveLength(1)
  })

  it("does not silently succeed when no source is enabled", async () => {
    const result = await fetchAllSources([], registry)
    expect(result.ok).toBe(false)
  })
})

describe("source routing", () => {
  it("resolves an item's publication, defaulting to ANN", () => {
    expect(sourceForItem(item("a")).id).toBe("ann")
    expect(sourceForItem({ source: { id: "animecorner", name: "Anime Corner" } }).id).toBe("animecorner")
    expect(sourceForItem({ source: { id: "unknown", name: "?" } }).id).toBe("ann")
  })

  it("routes an article fetch by hostname", () => {
    expect(sourceForUrl("https://animecorner.me/some-post/").id).toBe("animecorner")
    expect(sourceForUrl("https://www.animenewsnetwork.com/news/2026-12-18/x/.244893").id).toBe("ann")
  })

  it("applies each publication's own news rule", () => {
    const annReview = item("r", { link: "https://www.animenewsnetwork.com/review/foo/.1" })
    expect(isNewsFor(annReview)).toBe(false)

    const acRankings = item("k", {
      topics: ["Rankings", "Anime of the Week"],
      source: { id: "animecorner", name: "Anime Corner" },
    })
    expect(isNewsFor(acRankings)).toBe(false)

    const acNews = item("n", {
      topics: ["Anime News", "News"],
      source: { id: "animecorner", name: "Anime Corner" },
    })
    expect(isNewsFor(acNews)).toBe(true)
    // The whole publication is anime coverage.
    expect(isOnTopicFor(acNews)).toBe(true)
  })
})

describe("cross-source duplicate coverage", () => {
  it("queues the story once and records the second publication as a duplicate", () => {
    const title = "Witch on the Holy Night Movie Unveils New Key Visual"
    const annItem = item("ann-1", { title, source: { id: "ann", name: "Anime News Network" } })
    const acItem = item("ac-1", {
      title: "Witch on the Holy Night movie unveils new key visual!",
      source: { id: "animecorner", name: "Anime Corner" },
    })

    const selection = selectFeedItems([annItem, acItem], {
      now: new Date("2026-12-18T12:00:00.000Z"),
      isNews: isNewsFor,
      isOnTopic: isOnTopicFor,
    })

    expect(selection.accepted.map((entry) => entry.guid)).toEqual(["ann-1"])
    expect(selection.filtered).toHaveLength(1)
    expect(selection.filtered[0].reason).toBe("duplicate_title")
  })

  it("does not treat a repeat within one publication as a cross-source duplicate", () => {
    const title = "Star Tripper Manga Gets Anime in 2027"
    const first = item("ann-1", { title, source: { id: "ann", name: "Anime News Network" } })
    const second = item("ann-2", { title, source: { id: "ann", name: "Anime News Network" } })

    const selection = selectFeedItems([first, second], { now: new Date("2026-12-18T12:00:00.000Z") })
    expect(selection.accepted.map((entry) => entry.guid)).toEqual(["ann-1", "ann-2"])
  })
})
