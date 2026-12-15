import { describe, expect, it, vi } from "vitest"
import type { RewrittenArticle } from "./rewrite"
import { publishIngestRow } from "./publish"
import type { IngestRow, NewsStore } from "./store"

const PARAGRAPH = (word: string) => Array.from({ length: 40 }, () => word).join(" ")

const REWRITTEN: RewrittenArticle = {
  title: "Necromancer Isekai Adds Three Cast Members",
  excerpt: "The adaptation confirmed its main cast.",
  content: [PARAGRAPH("alpha"), PARAGRAPH("beta"), PARAGRAPH("gamma"), PARAGRAPH("delta")].join("\n\n"),
  tags: ["necromancer isekai"],
  category: "News",
  media: [
    {
      kind: "image" as const,
      src: "https://res.cloudinary.com/demo/poster.jpg",
      alt: "key visual",
      credit: "Image courtesy of REMOW",
      afterFraction: 0.25,
    },
    { kind: "video" as const, src: "", provider: "youtube" as const, id: "dQw4w9WgXcQ", afterFraction: 0.75 },
  ],
}

function row(overrides: Partial<IngestRow> = {}): IngestRow {
  return {
    id: 11,
    guid: "https://www.animenewsnetwork.com/cms/.1",
    source_url: "https://www.animenewsnetwork.com/news/2026-12-14/necromancer/.1",
    source_name: "Anime News Network",
    original_title: "Necromancer Isekai Anime Reveals Cast",
    original_published_at: "2026-12-14T09:00:00.000Z",
    image_url: "https://cdn.animenewsnetwork.com/thumb.jpg",
    topics: ["Anime"],
    status: "rewritten",
    attempts: 1,
    last_error: null,
    rewritten: REWRITTEN,
    post_id: null,
    created_at: "2026-12-14T09:05:00.000Z",
    updated_at: "2026-12-14T09:05:00.000Z",
    ...overrides,
  }
}

function store(overrides: Partial<NewsStore> = {}): NewsStore {
  return {
    insertItems: vi.fn(async () => 0),
    listCandidates: vi.fn(async () => []),
    countRemaining: vi.fn(async () => 0),
    getRow: vi.fn(async () => null),
    markRewritten: vi.fn(async () => {}),
    setStatus: vi.fn(async () => {}),
    findPostBySourceUrl: vi.fn(async () => null),
    chooseUniqueSlug: vi.fn(async (slug: string) => slug),
    insertPost: vi.fn(async (input) => ({ id: 42, slug: input.slug })),
    isUniqueViolation: vi.fn(() => false),
    ...overrides,
  }
}

const copyImage = async () => "https://res.cloudinary.com/demo/cover.jpg"

describe("publishIngestRow with in-body media", () => {
  it("stores each item against the paragraph it follows", async () => {
    const setPostInlineMedia = vi.fn(async () => {})
    const result = await publishIngestRow(row(), { store: store({ setPostInlineMedia }), copyImage })

    expect(result.ok).toBe(true)
    expect(setPostInlineMedia).toHaveBeenCalledTimes(1)
    const [postId, media] = setPostInlineMedia.mock.calls[0] as unknown as [number, { afterChunk: number; kind: string }[]]
    expect(postId).toBe(42)
    expect(media.map((item) => item.kind)).toEqual(["image", "video"])
    expect(media[0].afterChunk).toBe(1)
    expect(media[1].afterChunk).toBe(3)
  })

  it("publishes unchanged when the media column does not exist yet", async () => {
    const fake = store()
    const result = await publishIngestRow(row(), { store: fake, copyImage })
    expect(result).toMatchObject({ ok: true, postId: 42 })
    expect(fake.insertPost).toHaveBeenCalled()
  })

  it("still publishes when the media write fails", async () => {
    const setPostInlineMedia = vi.fn(async () => {
      throw new Error('column "inline_media" does not exist')
    })
    const log = vi.fn()
    const result = await publishIngestRow(row(), { store: store({ setPostInlineMedia }), copyImage, log })

    expect(result).toMatchObject({ ok: true, postId: 42 })
    expect(log.mock.calls.some(([line]) => String(line).includes("inline media not stored"))).toBe(true)
  })

  it("does not touch the media column for a post with no media", async () => {
    const setPostInlineMedia = vi.fn(async () => {})
    const result = await publishIngestRow(row({ rewritten: { ...REWRITTEN, media: [] } }), {
      store: store({ setPostInlineMedia }),
      copyImage,
    })
    expect(result.ok).toBe(true)
    expect(setPostInlineMedia).not.toHaveBeenCalled()
  })
})
