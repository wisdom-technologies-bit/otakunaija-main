import { describe, it, expect } from "vitest"
import { getOverview, listArticles, getAnalytics, medianReviewSeconds } from "@/lib/studio/queries"

describe("studio queries", () => {
  it("overview", async () => {
    const data = await getOverview(1)
    console.log(JSON.stringify(data, null, 1).slice(0, 1500))
    expect(data.series.length).toBe(30)
  })
  it("articles", async () => {
    const all = await listArticles(1, { tab: "all" }, null)
    console.log("all", all.total, all.rows.length)
    const drafts = await listArticles(1, { tab: "drafts", query: "sports" }, ["draft"])
    console.log("drafts", drafts.total, drafts.rows[0]?.title)
    expect(all.total).toBeGreaterThan(0)
  })
  it("analytics", async () => {
    const data = await getAnalytics(1, 30)
    console.log(JSON.stringify(data).slice(0, 600))
    expect(data.rows.length).toBeGreaterThan(0)
  })
  it("median", () => {
    expect(medianReviewSeconds([1,2,3])).toBeNull()
    expect(medianReviewSeconds([1,2,3,4,5])).toBe(3)
  })
})
