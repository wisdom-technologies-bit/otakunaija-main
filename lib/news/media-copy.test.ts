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
