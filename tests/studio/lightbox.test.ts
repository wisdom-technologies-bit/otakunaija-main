import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { StudioRenderer } from "@/components/studio/render/document"
import type { StudioDoc } from "@/lib/studio/schema"

/**
 * Prompt 52, 2.5: the reader lightbox.
 *
 * It has to work with no JavaScript at all, so the assertions are about the
 * markup: an anchor around the picture, an overlay with a matching id that is
 * hidden until it is the URL fragment, and a close link. The CSS rule that does
 * the hiding is asserted too, because the markup alone would show the overlay.
 */

const doc: StudioDoc = {
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "A paragraph." }] },
    {
      type: "image",
      attrs: { src: "https://res.cloudinary.com/demo/image/upload/v1/a.jpg", alt: "A poster on a wall", credit: "Studio" },
    },
  ],
} as unknown as StudioDoc

const html = renderToStaticMarkup(StudioRenderer({ doc } as never))
const css = readFileSync(join(import.meta.dirname, "..", "..", "app", "globals.css"), "utf8")

describe("reader image lightbox", () => {
  it("wraps the picture in a link to its overlay", () => {
    expect(html).toContain('class="reader-figure-link"')
    const href = /href="#(lightbox-[^"]+)"/.exec(html)?.[1]
    expect(href).toBeTruthy()
    expect(html).toContain(`id="${href}"`)
  })

  it("gives the link an accessible name", () => {
    expect(html).toMatch(/aria-label="Open image full size: A poster on a wall"/)
  })

  it("offers a close link inside the overlay", () => {
    expect(html).toContain('class="reader-lightbox-close"')
    expect(html).toContain('aria-label="Close image"')
  })

  it("hides the overlay until it is the target, so the big image is not downloaded", () => {
    expect(css).toMatch(/\.reader-lightbox\s*\{[^}]*display:\s*none/)
    expect(css).toMatch(/\.reader-lightbox:target\s*\{[^}]*display:\s*flex/)
  })

  it("keeps the caption and credit as they were", () => {
    expect(html).toContain("Credit: Studio")
  })

  it("adds no script of its own", () => {
    expect(html).not.toContain("<script")
  })
})
