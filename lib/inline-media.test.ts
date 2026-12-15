import { describe, expect, it } from "vitest"
import {
  assignChunks,
  capMedia,
  chunkForFraction,
  groupMediaByChunk,
  normalizeInlineMedia,
  parseVimeoId,
  parseYouTubeId,
  splitContentChunks,
  type InlineMedia,
} from "./inline-media"

const image = (src: string, extra: Partial<InlineMedia> = {}): InlineMedia => ({
  kind: "image",
  src,
  alt: "poster",
  ...extra,
})

const video = (id: string, extra: Partial<InlineMedia> = {}): InlineMedia => ({
  kind: "video",
  src: "",
  provider: "youtube",
  id,
  ...extra,
})

describe("parseYouTubeId", () => {
  it("reads every shape a news page uses", () => {
    expect(parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
    expect(parseYouTubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
    expect(parseYouTubeId("https://www.youtube.com/embed/dQw4w9WgXcQ?rel=0")).toBe("dQw4w9WgXcQ")
    expect(parseYouTubeId("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
    expect(parseYouTubeId("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
    expect(parseYouTubeId("https://m.youtube.com/watch?v=dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
    expect(parseYouTubeId("//www.youtube.com/embed/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ")
  })

  it("refuses anything that is not a YouTube video", () => {
    expect(parseYouTubeId("https://player.vimeo.com/video/123456789")).toBeNull()
    expect(parseYouTubeId("https://www.youtube.com/watch?v=short")).toBeNull()
    expect(parseYouTubeId("https://ads.example.com/iframe")).toBeNull()
    expect(parseYouTubeId("not a url")).toBeNull()
    expect(parseYouTubeId(null)).toBeNull()
  })
})

describe("parseVimeoId", () => {
  it("reads the shapes a news page uses", () => {
    expect(parseVimeoId("https://vimeo.com/123456789")).toEqual({ id: "123456789" })
    expect(parseVimeoId("https://player.vimeo.com/video/123456789?h=abc123def")).toEqual({
      id: "123456789",
      hash: "abc123def",
    })
    expect(parseVimeoId("https://www.vimeo.com/123456789/abc123def")).toEqual({ id: "123456789", hash: "abc123def" })
  })

  it("refuses anything that is not a Vimeo video", () => {
    expect(parseVimeoId("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull()
    expect(parseVimeoId("https://vimeo.com/channels/staffpicks")).toBeNull()
    expect(parseVimeoId("https://vimeo.com/")).toBeNull()
    expect(parseVimeoId("")).toBeNull()
  })

  it("keeps a Vimeo item and drops a bad hash", () => {
    const [kept] = normalizeInlineMedia([{ kind: "video", provider: "vimeo", id: "123456789", hash: "abc123def" }])
    expect(kept).toMatchObject({ provider: "vimeo", id: "123456789", hash: "abc123def" })

    const [noHash] = normalizeInlineMedia([{ kind: "video", provider: "vimeo", id: "123456789", hash: "no" }])
    expect(noHash.hash).toBeUndefined()

    // A Vimeo id can never fall through as a YouTube id.
    expect(normalizeInlineMedia([{ kind: "video", provider: "vimeo", id: "abc" }])).toEqual([])
  })
})

describe("capMedia", () => {
  it("keeps at most two pictures and one video", () => {
    const capped = capMedia([
      image("https://a/1.jpg"),
      image("https://a/2.jpg"),
      image("https://a/3.jpg"),
      video("dQw4w9WgXcQ"),
      video("aaaaaaaaaaa"),
    ])
    expect(capped.map((item) => item.kind)).toEqual(["image", "image", "video"])
    expect(capped.filter((item) => item.kind === "image").map((item) => item.src)).toEqual([
      "https://a/1.jpg",
      "https://a/2.jpg",
    ])
  })

  it("drops the same picture twice and an incomplete item", () => {
    const capped = capMedia([
      image("https://a/1.jpg"),
      image("https://a/1.jpg"),
      { kind: "video", src: "" },
      image(""),
    ])
    expect(capped).toHaveLength(1)
  })
})

describe("chunkForFraction", () => {
  it("always lands inside the body", () => {
    expect(chunkForFraction(0, 5)).toBe(1)
    expect(chunkForFraction(1, 5)).toBe(4)
    expect(chunkForFraction(0.5, 5)).toBe(3)
    expect(chunkForFraction(undefined, 1)).toBe(1)
    expect(chunkForFraction(0.9, 2)).toBe(1)
  })
})

describe("assignChunks", () => {
  it("fixes each item to a paragraph of the rewritten body", () => {
    const assigned = assignChunks(
      [image("https://a/1.jpg", { afterFraction: 0.3 }), video("dQw4w9WgXcQ", { afterFraction: 0.6 })],
      10,
    )
    expect(assigned.map((item) => item.afterChunk)).toEqual([3, 6])
    expect(assigned[1].provider).toBe("youtube")
  })
})

describe("normalizeInlineMedia", () => {
  it("keeps what a renderer can draw and drops the rest", () => {
    const normalized = normalizeInlineMedia([
      { kind: "image", src: "https://res.cloudinary.com/x/1.jpg", alt: "art", afterChunk: 2 },
      { kind: "image", src: "javascript:alert(1)" },
      { kind: "video", provider: "youtube", id: "dQw4w9WgXcQ", afterChunk: 3 },
      { kind: "video", id: "" },
      { kind: "iframe", src: "https://evil.example.com" },
      "nonsense",
      null,
    ])
    expect(normalized).toHaveLength(2)
    expect(normalized[0]).toMatchObject({ kind: "image", alt: "art", afterChunk: 2 })
    expect(normalized[1]).toMatchObject({ kind: "video", provider: "youtube", afterChunk: 3 })
  })

  it("returns nothing for a post that has no media column yet", () => {
    expect(normalizeInlineMedia(null)).toEqual([])
    expect(normalizeInlineMedia(undefined)).toEqual([])
    expect(normalizeInlineMedia("[]")).toEqual([])
  })
})

describe("align", () => {
  it("keeps a left or right float and drops anything else", () => {
    const [right] = normalizeInlineMedia([{ kind: "image", src: "https://x.test/a.jpg", align: "right" }])
    expect(right.align).toBe("right")

    const [left] = normalizeInlineMedia([{ kind: "image", src: "https://x.test/b.jpg", align: "left" }])
    expect(left.align).toBe("left")

    for (const junk of ["center", "RIGHT", 1, null, { side: "right" }]) {
      const [item] = normalizeInlineMedia([{ kind: "image", src: "https://x.test/c.jpg", align: junk }])
      expect(item.align).toBeUndefined()
    }
  })

  it("survives capping and chunk assignment", () => {
    const assigned = assignChunks([image("https://x.test/d.jpg", { align: "right" })], 5)
    expect(assigned[0]).toMatchObject({ align: "right", afterChunk: 1 })
  })
})

describe("splitContentChunks", () => {
  it("matches the reader's paragraph split", () => {
    expect(splitContentChunks("one\n\ntwo\n\n\n\nthree\n\n")).toEqual(["one", "two", "three"])
  })
})

describe("groupMediaByChunk", () => {
  it("groups by the paragraph each item follows", () => {
    const groups = groupMediaByChunk(
      [image("https://a/1.jpg", { afterChunk: 1 }), video("dQw4w9WgXcQ", { afterChunk: 2 })],
      3,
    )
    expect(groups.get(1)).toHaveLength(1)
    expect(groups.get(2)?.[0].kind).toBe("video")
    expect(groups.get(3)).toBeUndefined()
  })

  it("keeps an item visible when the body got shorter", () => {
    const groups = groupMediaByChunk([image("https://a/1.jpg", { afterChunk: 9 })], 2)
    expect(groups.get(2)).toHaveLength(1)
  })
})
