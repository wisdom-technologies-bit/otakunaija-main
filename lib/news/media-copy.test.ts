import { describe, expect, it, vi } from "vitest"
import { prepareMedia } from "./media-copy"

const items = [
  { kind: "image" as const, src: "https://cdn.animenewsnetwork.com/inline/ok.jpg", alt: "poster", credit: "Image courtesy of REMOW", afterFraction: 0.3 },
  { kind: "image" as const, src: "https://cdn.animenewsnetwork.com/inline/blocked.jpg", alt: "blocked", afterFraction: 0.5 },
  { kind: "video" as const, src: "", provider: "youtube" as const, id: "dQw4w9WgXcQ", afterFraction: 0.6 },
]

describe("prepareMedia", () => {
  it("moves pictures onto our CDN and leaves the video id alone", async () => {
    const copyImage = vi.fn(async (url: string | null) =>
      url && url.includes("blocked") ? { error: "image_http_403" } : { url: "https://res.cloudinary.com/demo/ok.jpg" },
    )
    const log = vi.fn()

    const prepared = await prepareMedia(items, copyImage, log)

    expect(prepared).toHaveLength(2)
    expect(prepared[0]).toMatchObject({ kind: "image", src: "https://res.cloudinary.com/demo/ok.jpg", credit: "Image courtesy of REMOW" })
    expect(prepared[0].afterFraction).toBeCloseTo(0.3, 5)
    expect(prepared[1]).toMatchObject({ kind: "video", id: "dQw4w9WgXcQ" })
    expect(log).toHaveBeenCalledTimes(1)
  })

  it("never throws when a copy blows up", async () => {
    const copyImage = vi.fn(async () => {
      throw new Error("boom")
    })
    const prepared = await prepareMedia(items, copyImage, vi.fn())
    expect(prepared.map((item) => item.kind)).toEqual(["video"])
  })

  it("is a no-op for an article with no media", async () => {
    const copyImage = vi.fn(async () => ({ url: "https://res.cloudinary.com/demo/x.jpg" }))
    await expect(prepareMedia([], copyImage)).resolves.toEqual([])
    expect(copyImage).not.toHaveBeenCalled()
  })
})

describe("prepareMedia galleries", () => {
  const gallery = {
    kind: "gallery" as const,
    src: "https://cdn.animenewsnetwork.com/inline/a.jpg",
    items: [
      { src: "https://cdn.animenewsnetwork.com/inline/a.jpg", alt: "A" },
      { src: "https://cdn.animenewsnetwork.com/inline/blocked.jpg", alt: "B" },
      { src: "https://cdn.animenewsnetwork.com/inline/c.jpg", alt: "C" },
    ],
    afterFraction: 0.4,
  }

  it("copies every picture in the gallery and drops the ones that fail", async () => {
    const copyImage = vi.fn(async (url: string | null) =>
      url && url.includes("blocked") ? { error: "image_http_403" } : { url: `https://res.cloudinary.com/demo/${url?.split("/").pop()}` },
    )
    const [prepared] = await prepareMedia([gallery], copyImage, vi.fn())

    expect(prepared.kind).toBe("gallery")
    expect(prepared.items?.map((picture) => picture.src)).toEqual([
      "https://res.cloudinary.com/demo/a.jpg",
      "https://res.cloudinary.com/demo/c.jpg",
    ])
    expect(prepared.afterFraction).toBeCloseTo(0.4, 5)
  })

  it("publishes a gallery that lost all but one picture as that picture", async () => {
    const copyImage = vi.fn(async (url: string | null) =>
      url && url.includes("blocked") ? null : url && !url.includes("/c.jpg") ? { url: "https://res.cloudinary.com/demo/a.jpg" } : null,
    )
    const [prepared] = await prepareMedia([gallery], copyImage, vi.fn())
    expect(prepared).toMatchObject({ kind: "image", src: "https://res.cloudinary.com/demo/a.jpg", alt: "A" })
  })

  it("drops a gallery when no picture survives", async () => {
    const prepared = await prepareMedia([gallery], async () => null, vi.fn())
    expect(prepared).toEqual([])
  })
})

describe("prepareMedia audio", () => {
  it("leaves audio and podcasts alone", async () => {
    const copyImage = vi.fn(async () => ({ url: "https://res.cloudinary.com/demo/x.jpg" }))
    const prepared = await prepareMedia(
      [
        { kind: "audio" as const, src: "https://cdn.example.com/ep.mp3", provider: "audio" as const },
        { kind: "audio" as const, src: "https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk", provider: "spotify" as const },
      ],
      copyImage,
    )
    expect(prepared.map((item) => item.kind)).toEqual(["audio", "audio"])
    expect(copyImage).not.toHaveBeenCalled()
  })
})
