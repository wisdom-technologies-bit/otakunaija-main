import { describe, expect, it } from "vitest"
import { buildPreview, truncate } from "@/lib/studio/social-preview"

describe("truncate", () => {
  it("leaves short text alone", () => {
    expect(truncate("Solo Leveling", 60)).toBe("Solo Leveling")
  })

  it("cuts on a word boundary and adds an ellipsis", () => {
    const out = truncate("Solo Leveling season three is confirmed and coming soon", 30)
    expect(out.endsWith("…")).toBe(true)
    expect(out.length).toBeLessThanOrEqual(30)
    expect(out).not.toMatch(/conf…$/)
  })

  it("collapses runs of whitespace so a pasted paragraph still reads", () => {
    expect(truncate("a   b\n\nc", 20)).toBe("a b c")
  })
})

describe("buildPreview", () => {
  const base = {
    title: "Solo Leveling season 3: everything we know so far about the anime",
    excerpt:
      "The second season ended on a cliffhanger and the third has been confirmed. Here is what we know about the release window, the studio and the arcs it will cover.",
    slug: "solo-leveling-season-3",
    coverImage: "https://res.cloudinary.com/demo/image/upload/a.jpg",
  }

  it("builds one card per platform with the canonical URL", () => {
    const model = buildPreview(base)
    expect(model.canonicalUrl).toBe("https://otakunaija.name.ng/blog/solo-leveling-season-3")
    expect(model.cards.map((card) => card.id)).toEqual(["google", "x", "whatsapp", "facebook"])
  })

  it("gives Google a title and description inside its limits", () => {
    const google = buildPreview(base).cards[0]
    expect(google.title.length).toBeLessThanOrEqual(60)
    expect(google.description.length).toBeLessThanOrEqual(160)
    expect(google.truncated).toBe(true)
  })

  it("shows the cover on the social cards but not in the Google result", () => {
    const model = buildPreview(base)
    expect(model.cards[0].image).toBeNull()
    for (const card of model.cards.slice(1)) expect(card.image).toBe(base.coverImage)
  })

  it("warns when there is no excerpt, no cover, or the title is too long", () => {
    const model = buildPreview({ ...base, excerpt: "", coverImage: null })
    const text = model.warnings.join(" ")
    expect(text).toMatch(/no excerpt/)
    expect(text).toMatch(/cover image/)
    expect(text).toMatch(/Google cuts the title/)
  })

  it("says nothing when everything fits", () => {
    const model = buildPreview({
      title: "Solo Leveling season 3 is confirmed",
      excerpt:
        "The third season has been confirmed with the same studio. Here is what we know about the release window and the arcs it will cover.",
      slug: "solo-leveling-3",
      coverImage: "https://res.cloudinary.com/demo/image/upload/a.jpg",
    })
    expect(model.warnings).toEqual([])
  })

  it("falls back to /blog/untitled rather than producing a broken URL", () => {
    expect(buildPreview({ ...base, slug: "" }).canonicalUrl).toBe("https://otakunaija.name.ng/blog/untitled")
  })
})
