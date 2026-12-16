import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { ArticleAudio } from "./article-audio"

describe("ArticleAudio", () => {
  it("plays a file with the browser's own player and downloads nothing up front", () => {
    const html = renderToStaticMarkup(
      createElement(ArticleAudio, {
        item: { kind: "audio", src: "https://cdn.example.com/ep.mp3", provider: "audio", caption: "Episode 12" },
      }),
    )
    expect(html).toContain("<audio")
    expect(html).toContain('preload="none"')
    expect(html).toContain("https://cdn.example.com/ep.mp3")
    expect(html).toContain("Episode 12")
    expect(html).not.toContain("<iframe")
  })

  it("frames a podcast host behind the click-to-load facade", () => {
    const html = renderToStaticMarkup(
      createElement(ArticleAudio, {
        item: { kind: "audio", src: "https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk", provider: "spotify" },
      }),
    )
    expect(html).toContain("Play Spotify episode")
    expect(html).toContain("Loads from open.spotify.com after you tap play")
    expect(html).not.toContain("<iframe")
  })

  it("draws nothing without a source", () => {
    expect(renderToStaticMarkup(createElement(ArticleAudio, { item: { kind: "audio", src: "" } }))).toBe("")
  })
})
