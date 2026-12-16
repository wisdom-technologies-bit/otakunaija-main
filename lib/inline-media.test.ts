import { describe, expect, it } from "vitest"
import {
  assignChunks,
  capMedia,
  chunkForFraction,
  groupGalleries,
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
  it("keeps every picture but only one player", () => {
    const capped = capMedia([
      image("https://a/1.jpg"),
      image("https://a/2.jpg"),
      image("https://a/3.jpg"),
      image("https://a/4.jpg"),
      video("dQw4w9WgXcQ"),
      video("aaaaaaaaaaa"),
    ])
    expect(capped.filter((item) => item.kind === "image").map((item) => item.src)).toEqual([
      "https://a/1.jpg",
      "https://a/2.jpg",
      "https://a/3.jpg",
      "https://a/4.jpg",
    ])
    expect(capped.filter((item) => item.kind === "video")).toHaveLength(1)
  })

  it("keeps a gallery and drops one with a single picture", () => {
    const capped = capMedia([
      { kind: "gallery", src: "https://a/1.jpg", items: [{ src: "https://a/1.jpg" }, { src: "https://a/2.jpg" }] },
      { kind: "gallery", src: "https://a/3.jpg", items: [{ src: "https://a/3.jpg" }] },
    ])
    expect(capped).toHaveLength(1)
    expect(capped[0].kind).toBe("gallery")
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

describe("groupGalleries", () => {
  it("turns pictures that sit together into one gallery", () => {
    const grouped = groupGalleries([
      { item: image("https://a/1.jpg", { caption: "one" }), fraction: 0.2 },
      { item: image("https://a/2.jpg"), fraction: 0.2 },
      { item: image("https://a/3.jpg"), fraction: 0.2 },
    ])
    expect(grouped).toHaveLength(1)
    expect(grouped[0]).toMatchObject({ kind: "gallery", src: "https://a/1.jpg", afterFraction: 0.2 })
    expect(grouped[0].items?.map((picture) => picture.src)).toEqual([
      "https://a/1.jpg",
      "https://a/2.jpg",
      "https://a/3.jpg",
    ])
  })

  it("keeps a lone picture as a picture, and copy between pictures splits them", () => {
    const grouped = groupGalleries([
      { item: image("https://a/1.jpg"), fraction: 0.1 },
      { item: image("https://a/2.jpg"), fraction: 0.4 },
      { item: image("https://a/3.jpg"), fraction: 0.4 },
    ])
    expect(grouped.map((item) => item.kind)).toEqual(["image", "gallery"])
    expect(grouped[0].afterFraction).toBeCloseTo(0.1, 5)
  })

  it("never puts a floated picture in a gallery", () => {
    const grouped = groupGalleries([
      { item: image("https://a/float.jpg", { align: "right" }), fraction: 0.3 },
      { item: image("https://a/1.jpg"), fraction: 0.3 },
    ])
    expect(grouped.map((item) => item.kind)).toEqual(["image", "image"])
    expect(grouped[0].align).toBe("right")
  })

  it("keeps the player's place and every picture around it", () => {
    const grouped = groupGalleries([
      { item: image("https://a/1.jpg"), fraction: 0.1 },
      { item: video("dQw4w9WgXcQ"), fraction: 0.5 },
      { item: image("https://a/2.jpg"), fraction: 0.9 },
    ])
    expect(grouped.map((item) => item.kind)).toEqual(["image", "video", "image"])
    expect(grouped[1].afterFraction).toBeCloseTo(0.5, 5)
  })
})

describe("normalizeInlineMedia galleries", () => {
  it("keeps a gallery and drops broken pictures inside it", () => {
    const [gallery] = normalizeInlineMedia([
      {
        kind: "gallery",
        items: [{ src: "https://a/1.jpg" }, { src: "javascript:alert(1)" }, { src: "https://a/2.jpg" }, { src: "https://a/2.jpg" }],
        afterChunk: 2,
      },
    ])
    expect(gallery.kind).toBe("gallery")
    expect(gallery.items?.map((picture) => picture.src)).toEqual(["https://a/1.jpg", "https://a/2.jpg"])
    expect(gallery.afterChunk).toBe(2)
  })

  it("publishes a gallery that lost all but one picture as that picture", () => {
    const [only] = normalizeInlineMedia([{ kind: "gallery", items: [{ src: "https://a/1.jpg", alt: "poster" }] }])
    expect(only).toMatchObject({ kind: "image", src: "https://a/1.jpg", alt: "poster" })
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
