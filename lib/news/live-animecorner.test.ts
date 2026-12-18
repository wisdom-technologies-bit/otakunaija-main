import { describe, expect, it } from "vitest"
import { fetchAnimeCornerArticle, fetchAnimeCornerFeed, isAnimeCornerNews } from "./animecorner"
import { fetchAllSources } from "./sources"

/**
 * Hits Anime Corner for real, like lib/news/live-dry-run.test.ts. Opt in with
 * `LIVE_ANN=1 npx vitest run lib/news/live-animecorner.test.ts`.
 *
 * This is the check that the scraper still reads the live page: the feed, the
 * `.entry-content` body, the lazy pictures and the wrapper video.
 */
const LIVE = process.env.LIVE_ANN === "1"

describe.runIf(LIVE)("live Anime Corner", () => {
  it("reads the public feed", async () => {
    const feed = await fetchAnimeCornerFeed()
    if (!feed.ok) throw new Error(`feed failed: ${feed.error}`)

    const items = feed.data.items
    expect(items.length).toBeGreaterThan(9)

    for (const item of items) {
      expect(item.guid).toMatch(/^https:\/\/animecorner\.me\//)
      expect(item.link).toContain("https://animecorner.me/")
      expect(item.title.length).toBeGreaterThan(0)
    }

    const newest = items[0]?.publishedAt
    expect(newest).not.toBeNull()
    const ageHours = (Date.now() - Date.parse(newest as string)) / 3_600_000
    expect(ageHours).toBeLessThan(48)
  }, 30_000)

  it("reads a real news article body", async () => {
    const feed = await fetchAnimeCornerFeed()
    if (!feed.ok) throw new Error(`feed failed: ${feed.error}`)

    const target = feed.data.items.find((item) => isAnimeCornerNews(item))
    expect(target).toBeDefined()
    if (!target) return

    const article = await fetchAnimeCornerArticle(target.link)
    if (!article.ok) throw new Error(`article failed: ${article.error}`)

    expect(article.data.title?.length ?? 0).toBeGreaterThan(0)
    expect(article.data.text.length).toBeGreaterThan(400)
    expect(article.data.paragraphs.length).toBeGreaterThanOrEqual(3)
    expect(article.data.text).not.toContain("Related posts")
    expect(article.data.imageUrl ?? "").toContain("animecorner.me")
  }, 45_000)

  it("keeps the weekly rankings out of the news lane", async () => {
    const feed = await fetchAnimeCornerFeed()
    if (!feed.ok) throw new Error(`feed failed: ${feed.error}`)

    const rankings = feed.data.items.find((item) => /rankings/i.test(item.title))
    if (!rankings) return
    expect(isAnimeCornerNews(rankings)).toBe(false)
  }, 30_000)

  it("arrives through the source layer tagged as Anime Corner", async () => {
    const result = await fetchAllSources(["animecorner"])
    if (!result.ok) throw new Error(`sources failed: ${result.error}`)

    expect(result.data.items.length).toBeGreaterThan(9)
    expect(result.data.items.every((item) => item.source?.id === "animecorner")).toBe(true)
    expect(result.data.items[0].source?.name).toBe("Anime Corner")
  }, 30_000)
})
