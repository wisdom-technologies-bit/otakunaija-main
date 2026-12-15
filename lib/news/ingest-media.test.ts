import { describe, expect, it, vi } from "vitest"
import { runNewsIngest } from "./ingest"
import type { IngestRow, NewsStore } from "./store"
import type { RewrittenArticle } from "./rewrite"

const PARAGRAPH = (word: string) => Array.from({ length: 60 }, () => word).join(" ")

const ROW: IngestRow = {
  id: 3,
  guid: "https://www.animenewsnetwork.com/cms/.99",
  source_url: "https://www.animenewsnetwork.com/news/2026-12-14/necromancer/.99",
  source_name: "Anime News Network",
  original_title: "Necromancer Isekai Anime Reveals Cast",
  original_published_at: "2026-12-14T09:00:00.000Z",
  image_url: "https://cdn.animenewsnetwork.com/thumb.jpg",
  topics: ["Anime"],
  status: "pending",
  attempts: 0,
  last_error: null,
  rewritten: null,
  post_id: null,
  created_at: "2026-12-14T09:05:00.000Z",
  updated_at: "2026-12-14T09:05:00.000Z",
}

const ARTICLE = {
  url: ROW.source_url,
  title: ROW.original_title,
  imageUrl: ROW.image_url,
  paragraphs: ["first", "second", "third"],
  text: "Source text long enough for the pipeline to accept it.",
  media: [
    { kind: "image" as const, src: "https://cdn.animenewsnetwork.com/inline/poster.jpg", alt: "key visual", credit: "Image courtesy of REMOW", afterFraction: 1 / 3 },
    { kind: "video" as const, src: "", provider: "youtube" as const, id: "dQw4w9WgXcQ", afterFraction: 2 / 3 },
  ],
}

const REWRITE: RewrittenArticle = {
  title: "Necromancer Isekai Confirms Its Cast and Staff",
  excerpt: "The adaptation named its leads.",
  content: [PARAGRAPH("alpha"), PARAGRAPH("beta"), PARAGRAPH("gamma")].join("\n\n"),
  tags: ["necromancer isekai"],
  category: "News",
}

function makeStore(overrides: Partial<NewsStore> = {}): NewsStore {
  return {
    insertItems: vi.fn(async () => 1),
    listCandidates: vi.fn(async () => [ROW]),
    countRemaining: vi.fn(async () => 0),
    getRow: vi.fn(async () => ROW),
    markRewritten: vi.fn(async () => {}),
    setStatus: vi.fn(async () => {}),
    findPostBySourceUrl: vi.fn(async () => null),
    chooseUniqueSlug: vi.fn(async (slug: string) => slug),
    insertPost: vi.fn(async (input) => ({ id: 77, slug: input.slug })),
    isUniqueViolation: vi.fn(() => false),
    setPostInlineMedia: vi.fn(async () => {}),
    ...overrides,
  }
}

function deps(store: NewsStore, overrides: Record<string, unknown> = {}) {
  return {
    store,
    fetchFeed: vi.fn(async () => ({ ok: true as const, data: { items: [] } })),
    fetchArticle: vi.fn(async () => ({ ok: true as const, data: ARTICLE })),
    rewrite: vi.fn(async () => ({ ok: true as const, data: REWRITE })),
    copyImage: vi.fn(async () => "https://res.cloudinary.com/demo/poster.jpg"),
    push: vi.fn(async () => {}),
    now: () => new Date("2026-12-14T12:00:00.000Z"),
    ...overrides,
  } as unknown as Parameters<typeof runNewsIngest>[1]
}

describe("runNewsIngest with in-body media", () => {
  it("stores the copied media with the draft and publishes it", async () => {
    const store = makeStore()
    const run = deps(store)
    const result = await runNewsIngest({ limit: 1 }, run)

    expect(result.published).toBe(1)

    const marked = (store.markRewritten as unknown as { mock: { calls: [number, RewrittenArticle, number][] } }).mock.calls[0]
    const media = marked[1].media ?? []
    expect(media).toHaveLength(2)
    expect(media[0]).toMatchObject({ kind: "image", src: "https://res.cloudinary.com/demo/poster.jpg" })
    expect(media[1]).toMatchObject({ kind: "video", id: "dQw4w9WgXcQ" })

    expect(store.setPostInlineMedia).toHaveBeenCalledTimes(1)
  })

  it("keeps the draft text untouched when a picture cannot be copied", async () => {
    const store = makeStore()
    const run = deps(store, { copyImage: vi.fn(async () => ({ error: "image_http_403" as const })) })
    const result = await runNewsIngest({ limit: 1 }, run)

    expect(result.published).toBe(1)
    const marked = (store.markRewritten as unknown as { mock: { calls: [number, RewrittenArticle, number][] } }).mock.calls[0]
    expect((marked[1].media ?? []).map((item) => item.kind)).toEqual(["video"])
  })

  it("leaves an article with no media exactly as before", async () => {
    const store = makeStore()
    const run = deps(store, {
      fetchArticle: vi.fn(async () => ({ ok: true as const, data: { ...ARTICLE, media: [] } })),
    })
    const result = await runNewsIngest({ limit: 1 }, run)

    expect(result.published).toBe(1)
    const marked = (store.markRewritten as unknown as { mock: { calls: [number, RewrittenArticle, number][] } }).mock.calls[0]
    expect(marked[1]).not.toHaveProperty("media")
    expect(store.setPostInlineMedia).not.toHaveBeenCalled()
  })
})
