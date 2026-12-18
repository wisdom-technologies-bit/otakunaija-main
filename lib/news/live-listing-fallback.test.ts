import { describe, expect, it } from "vitest"
import { fetchFeed } from "./ann"
import { fetchFeedWithFallback, fetchListing, newestAgeHours } from "./ann-fallback"

/**
 * Hits ANN for real, like lib/news/live-dry-run.test.ts. Opt in with
 * `LIVE_ANN=1 npx vitest run lib/news/live-listing-fallback.test.ts`.
 *
 * This is the check that proves the bypass works when the RSS endpoint is
 * broken: the listing must still carry articles newer than the feed's newest.
 */
const LIVE = process.env.LIVE_ANN === "1"

describe.runIf(LIVE)("live ANN listing fallback", () => {
  it("reads articles from the public listing", async () => {
    const listing = await fetchListing()
    if (!listing.ok) throw new Error(`listing failed: ${listing.error}`)

    const items = listing.data.items
    expect(items.length).toBeGreaterThan(9)

    for (const item of items) {
      expect(item.guid).toMatch(/^https:\/\/www\.animenewsnetwork\.com\/(cms\/\.\d+|news\/)/)
      expect(item.link).toContain("https://www.animenewsnetwork.com/news/")
      expect(item.title.length).toBeGreaterThan(0)
    }

    expect(newestAgeHours(items, new Date())).not.toBeNull()
  }, 30_000)

  it("beats a stale feed with fresher articles", async () => {
    const feed = await fetchFeed()
    const merged = await fetchFeedWithFallback()
    if (!merged.ok) throw new Error(`fallback failed: ${merged.error}`)

    expect(merged.data.items.length).toBeGreaterThan(0)

    const feedAge = feed.ok ? newestAgeHours(feed.data.items, new Date()) : null
    const stale = !feed.ok || feedAge === null || feedAge > 3

    // The invariant: when the feed is broken or quiet, the fallback must bring
    // back something the feed did not have.
    if (stale && feed.ok) {
      const mergedAge = newestAgeHours(merged.data.items, new Date())
      expect(mergedAge).not.toBeNull()
      expect(mergedAge as number).toBeLessThan(feedAge as number)
    }
  }, 45_000)
})
