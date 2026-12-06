import { describe, expect, it } from "vitest"
import { buildChecklist, failedItemLabels } from "./checklist"

const BODY = Array.from({ length: 320 }, (_, index) => `word${index}`).join(" ")

const VALID = {
  title: "A real headline about an anime",
  excerpt: "x".repeat(150),
  category: "News",
  tags: ["anime"],
  coverImage: "https://res.cloudinary.com/demo/image/upload/a.jpg",
  coverCredit: "Art: Studio / Publisher",
  contentMd: BODY,
  sources: [{ url: "https://example.com/report", label: "Report" }],
  categoryIsNews: true,
  imageHosts: ["res.cloudinary.com"],
}

describe("buildChecklist", () => {
  it("passes a complete news submission", () => {
    const result = buildChecklist(VALID)
    expect(result.canSubmit).toBe(true)
    expect(result.wordCount).toBe(320)
  })

  it("blocks a short body", () => {
    const result = buildChecklist({ ...VALID, contentMd: "Too short." })
    expect(result.canSubmit).toBe(false)
    expect(failedItemLabels(result)).toContain("At least 300 words")
  })

  it("requires a source for news but not for a review", () => {
    const news = buildChecklist({ ...VALID, sources: [] })
    expect(news.canSubmit).toBe(false)

    const review = buildChecklist({ ...VALID, category: "Reviews", categoryIsNews: false, sources: [] })
    expect(review.canSubmit).toBe(true)
  })

  it("requires a cover image and a credit", () => {
    expect(buildChecklist({ ...VALID, coverImage: "" }).canSubmit).toBe(false)
    expect(buildChecklist({ ...VALID, coverCredit: "" }).canSubmit).toBe(false)
  })

  it("enforces the excerpt window", () => {
    expect(buildChecklist({ ...VALID, excerpt: "x".repeat(80) }).canSubmit).toBe(false)
    expect(buildChecklist({ ...VALID, excerpt: "x".repeat(260) }).canSubmit).toBe(false)
  })

  it("blocks hotlinked images and javascript: links", () => {
    const hotlink = buildChecklist({ ...VALID, contentMd: `${BODY}\n\n![x](https://other-host.example/x.png)` })
    expect(hotlink.canSubmit).toBe(false)

    const js = buildChecklist({ ...VALID, contentMd: `${BODY}\n\n[x](javascript:alert(1))` })
    expect(js.canSubmit).toBe(false)
  })

  it("blocks more than two external links", () => {
    const body = `${BODY}\n\n[a](https://a.example) [b](https://b.example) [c](https://c.example)`
    expect(buildChecklist({ ...VALID, contentMd: body }).canSubmit).toBe(false)
  })

  it("does not count internal links as external", () => {
    const body = `${BODY}\n\n[a](/blog/x) [b](/blog/y) [c](/blog/z)`
    expect(buildChecklist({ ...VALID, contentMd: body }).canSubmit).toBe(true)
  })
})
