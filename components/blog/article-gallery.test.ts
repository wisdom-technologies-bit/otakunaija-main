import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ArticleGallery } from "./article-gallery"

const images = [
  { src: "https://res.cloudinary.com/demo/1.jpg", alt: "One", caption: "First", credit: "Image via the site" },
  { src: "https://res.cloudinary.com/demo/2.jpg", alt: "Two" },
  { src: "https://res.cloudinary.com/demo/3.jpg", alt: "Three" },
]

const render = (count: number) =>
  renderToStaticMarkup(createElement(ArticleGallery, { id: "gallery-abc", images: images.slice(0, count) }))

describe("ArticleGallery", () => {
  it("links each thumbnail to its own overlay", () => {
    const html = render(3)
    expect(html).toContain('href="#gallery-abc-1"')
    expect(html).toContain('id="gallery-abc-3"')
    expect(html.match(/reader-lightbox"/g)).toHaveLength(3)
    expect(html).toContain("3 pictures")
  })

  it("steps with links, so no script is needed", () => {
    const html = render(3)
    expect(html).toContain('href="#gallery-abc-2"')
    expect(html).toContain('class="reader-lightbox-nav reader-lightbox-next"')
    expect(html).toContain('class="reader-lightbox-nav reader-lightbox-prev"')
    expect(html).toContain("2 / 3")
    // The first overlay has no previous, the last has no next.
    expect(html.match(/reader-lightbox-prev/g)).toHaveLength(2)
    expect(html.match(/reader-lightbox-next/g)).toHaveLength(2)
  })

  it("shows a picture's caption and credit inside the overlay", () => {
    const html = render(2)
    expect(html).toContain("First")
    expect(html).toContain("Image via the site")
  })

  it("draws nothing for a single picture", () => {
    expect(render(1)).toBe("")
  })
})
