/**
 * The article's JSON-LD (prompt 54 Part 2.2).
 *
 * Parsed as JSON, not string-matched, so a broken object is a failing test
 * rather than a page that looks fine and tells Google nothing.
 */
import { describe, expect, it } from "vitest"
import { buildArticleJsonLd, countWords, sameAsFor } from "@/lib/studio/structured-data"

const post = {
  slug: "frieren-season-two",
  title: "Frieren season two is confirmed",
  excerpt: "Madhouse returns.",
  content: "word ".repeat(600).trim(),
  category: "News",
  tags: ["Frieren", "Madhouse"],
  author: "Wisdom",
  published_at: "2026-12-01T09:00:00.000Z",
  last_modified_at: "2026-12-10T09:00:00.000Z",
  read_time: 4,
  source_url: "https://www.animenewsnetwork.com/example",
  source_name: "Anime News Network",
}

const entities = [
  { name: "Frieren", type: "anime" as const, slug: "frieren", anilistId: 154587, malId: 52991 },
  { name: "Madhouse", type: "studio" as const, slug: "madhouse", anilistId: null, malId: null },
]

function build(overrides: Partial<Parameters<typeof buildArticleJsonLd>[0]> = {}) {
  return buildArticleJsonLd({
    post,
    coverUrl: "https://res.cloudinary.com/demo/image/upload/cover.jpg",
    authorUrl: "https://otakunaija.name.ng/authors/wisdom",
    entities,
    corrections: [],
    studioAuthored: true,
    ...overrides,
  })
}

describe("buildArticleJsonLd", () => {
  it("uses NewsArticle for a News post and BlogPosting otherwise", () => {
    expect(build()["@type"]).toBe("NewsArticle")
    expect(build({ post: { ...post, category: "Guides", source_url: null } })["@type"]).toBe("BlogPosting")
  })

  it("carries the fields Google asks for", () => {
    const data = build()
    expect(data.headline).toBe(post.title)
    expect(data.datePublished).toBe(post.published_at)
    expect(data.dateModified).toBe(post.last_modified_at)
    expect(data.wordCount).toBe(600)
    expect(data.timeRequired).toBe("PT4M")
    expect(data.articleSection).toBe("News")
    expect(data.keywords).toBe("Frieren, Madhouse")
    expect(data.inLanguage).toBe("en-NG")
    expect(data.isAccessibleForFree).toBe(true)
    expect(Array.isArray(data.image)).toBe(true)
    expect(data.mainEntityOfPage).toEqual({ "@type": "WebPage", "@id": "https://otakunaija.name.ng/blog/frieren-season-two" })
  })

  it("builds about/mentions from the entities, with sameAs to the authority records", () => {
    const data = build() as { about: { name: string; "@type": string; sameAs?: string[] }[] }
    expect(data.about).toHaveLength(2)
    expect(data.about[0]["@type"]).toBe("TVSeries")
    expect(data.about[0].sameAs).toContain("https://anilist.co/anime/154587")
    expect(data.about[0].sameAs).toContain("https://myanimelist.net/anime/52991")
    // A studio has no authority IDs stored, so no sameAs is invented.
    expect(data.about[1]["@type"]).toBe("Organization")
    expect(data.about[1].sameAs).toBeUndefined()
  })

  it("adds CorrectionComment entries from the log", () => {
    const data = build({
      corrections: [
        {
          id: 1,
          postId: 2,
          kind: "correction",
          summary: "We said season two; it is season three.",
          bodyText: "Correction text",
          createdAt: new Date("2026-12-11T10:00:00.000Z"),
          pinned: true,
          bumpsModified: true,
        } as never,
      ],
    }) as { correction: { "@type": string; text: string }[] }
    expect(data.correction[0]["@type"]).toBe("CorrectionComment")
    expect(data.correction[0].text).toContain("season three")
  })

  it("never claims a correction when the log is empty", () => {
    expect(build()).not.toHaveProperty("correction")
  })

  it("marks the author as a Person for studio writing, an Organization otherwise", () => {
    expect((build().author as { "@type": string })["@type"]).toBe("Person")
    expect((build({ studioAuthored: false }).author as { "@type": string })["@type"]).toBe("Organization")
  })

  it("counts words without being fooled by whitespace", () => {
    expect(countWords("  one   two \n three ")).toBe(3)
    expect(countWords("")).toBe(0)
  })

  it("builds sameAs only for stored ids", () => {
    expect(sameAsFor({ type: "manga", anilistId: 1, malId: 2 })).toEqual([
      "https://anilist.co/manga/1",
      "https://myanimelist.net/manga/2",
    ])
    expect(sameAsFor({ type: "topic", anilistId: null, malId: null })).toEqual([])
  })
})
