import { describe, expect, it } from "vitest"
import { alignFromClass, extractArticle } from "./ann"

const ARTICLE = `<!doctype html>
<html><head>
  <meta property="og:title" content="Necromancer Isekai Anime Reveals Cast and Staff">
  <meta property="og:image" content="https://cdn.animenewsnetwork.com/thumbnails/crop600x315/necromancer.jpg">
</head>
<body>
  <div class="KonaBody">
    <div class="meat">
      <p>The story follows Matteo, who is reincarnated as the grandson of an aristocrat and learns to use ancient magic while hatching dragon eggs in a faraway kingdom.</p>
      <figure>
        <img src="//cdn.animenewsnetwork.com/inline/poster.jpg" alt="Necromancer Isekai key visual">
        <figcaption class="credit">Image courtesy of REMOW</figcaption>
      </figure>
      <p>The anime stars Maaya Uchida as Matteo, Yuki Yomichi as Ishtar and Sayako Tojo as Hecate, with Masahiko Komino directing at I-a-unch BOX.</p>
      <iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" title="Trailer"></iframe>
      <p>Junko Yamanaka is adapting the character designs and the series is scheduled to premiere in Japan some time next year.</p>
    </div>
  </div>
</body></html>`

describe("extractArticle media", () => {
  it("records the picture and the player in document order", () => {
    const result = extractArticle(ARTICLE, "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const media = result.data.media ?? []
    expect(media).toHaveLength(2)
    expect(media[0]).toMatchObject({
      kind: "image",
      src: "https://cdn.animenewsnetwork.com/inline/poster.jpg",
      alt: "Necromancer Isekai key visual",
      credit: "Image courtesy of REMOW",
    })
    expect(media[1]).toMatchObject({ kind: "video", provider: "youtube", id: "dQw4w9WgXcQ" })

    // The first picture came after the opening paragraph, the player after the second.
    expect(result.data.paragraphs).toHaveLength(3)
    expect(media[0].afterFraction).toBeCloseTo(1 / 3, 5)
    expect(media[1].afterFraction).toBeCloseTo(2 / 3, 5)
  })

  it("keeps the body text exactly as before: no captions, no credits", () => {
    const result = extractArticle(ARTICLE, "https://www.animenewsnetwork.com/news/x/.1")
    if (!result.ok) return
    expect(result.data.text).toContain("reincarnated as the grandson")
    expect(result.data.text).not.toContain("Image courtesy of REMOW")
    expect(result.data.text).not.toContain("Trailer")
  })

  it("does not repeat the cover inside the body", () => {
    const html = ARTICLE.replace(
      "//cdn.animenewsnetwork.com/inline/poster.jpg",
      "https://cdn.animenewsnetwork.com/thumbnails/crop600x315/necromancer.jpg",
    )
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    if (!result.ok) return
    expect((result.data.media ?? []).map((item) => item.kind)).toEqual(["video"])
  })

  it("picks up a bare inline picture that is not in a figure", () => {
    const html = ARTICLE.replace("<iframe", '<p><img src="//cdn.animenewsnetwork.com/inline/chart.png"></p><iframe')
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    if (!result.ok) return
    const images = (result.data.media ?? []).filter((item) => item.kind === "image")
    expect(images.map((item) => item.src)).toEqual([
      "https://cdn.animenewsnetwork.com/inline/poster.jpg",
      "https://cdn.animenewsnetwork.com/inline/chart.png",
    ])
  })

  it("ignores a player from a provider the reader cannot draw", () => {
    const html = ARTICLE.replace("https://www.youtube.com/embed/dQw4w9WgXcQ", "https://example.com/embed/123456")
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    if (!result.ok) return
    expect((result.data.media ?? []).map((item) => item.kind)).toEqual(["image"])
  })

  it("never treats a picture in an infobox or a related box as body media", () => {
    const html = ARTICLE.replace(
      "</div>\n  </div>",
      `<div class="infobox"><img src="//cdn.animenewsnetwork.com/infobox/staff.jpg"></div>
      <aside class="related"><p>Related: another report entirely, long enough to look like a paragraph of copy.</p></aside>
      </div>
  </div>`,
    )
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    if (!result.ok) return
    const sources = (result.data.media ?? []).map((item) => item.src)
    expect(sources).not.toContain("https://cdn.animenewsnetwork.com/infobox/staff.jpg")
    expect(result.data.text).not.toContain("Related: another report")
  })

  it("reports no media for a plain text article", () => {
    const html = ARTICLE.replace(/<figure>[\s\S]*?<\/figure>/, "").replace(/<iframe[\s\S]*?<\/iframe>/, "")
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    if (!result.ok) return
    expect(result.data.media ?? []).toEqual([])
  })
})

const FLOATED = `<!doctype html>
<html><head>
  <meta property="og:title" content="Golden Kamuy Final Arc Heads to Theatres">
  <meta property="og:image" content="https://cdn.animenewsnetwork.com/thumbnails/crop600x315/kamuy.jpg">
</head>
<body>
  <div class="KonaBody">
    <div class="meat">
      <p>The final arc of the Golden Kamuy anime will play in Japanese theatres from March 26 before its television broadcast later in the spring season.</p>
      <figure class="fright">
        <img src="//cdn.animenewsnetwork.com/inline/kamuy-runaway.jpg" alt="Golden Kamuy Runaway Train arc">
        <figcaption class="credit">Image via <a href="https://kamuy-anime.com/">Golden Kamuy anime's website</a></figcaption>
        <figcaption class="credit copyright"><div class="text">© Satoru Noda/SHUEISHA, GOLDEN KAMUY Project</div></figcaption>
      </figure>
      <p>The staff returns from the previous season, with Hitoshi Nanba directing and Noboru Takagi handling the series scripts at Geno Studio.</p>
      <figure>
        <img src="//cdn.animenewsnetwork.com/inline/kamuy-wide.jpg" alt="Wide key visual">
        <figcaption class="credit">Image via the anime's website</figcaption>
      </figure>
      <p>The manga ran in Shueisha's Weekly Young Jump and the final compiled volume shipped in Japan earlier this year.</p>
    </div>
  </div>
</body></html>`

describe("floated pictures", () => {
  it("reads ANN's float class and keeps both credit lines", () => {
    const result = extractArticle(FLOATED, "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const [portrait, wide] = result.data.media ?? []
    expect(portrait).toMatchObject({
      kind: "image",
      src: "https://cdn.animenewsnetwork.com/inline/kamuy-runaway.jpg",
      align: "right",
      credit: "Image via Golden Kamuy anime's website — © Satoru Noda/SHUEISHA, GOLDEN KAMUY Project",
    })
    // A plain figure stays full width: no align, so no wrap.
    expect(wide.align).toBeUndefined()
  })

  it("only trusts the class names that mean a float", () => {
    expect(alignFromClass("fright")).toBe("right")
    expect(alignFromClass("KonaBody fright wide")).toBe("right")
    expect(alignFromClass("fleft")).toBe("left")
    expect(alignFromClass("alignright")).toBe("right")
    expect(alignFromClass("figure")).toBeUndefined()
    expect(alignFromClass(undefined)).toBeUndefined()
    // A word that merely contains "fright" is not a float.
    expect(alignFromClass("frightful")).toBeUndefined()
  })
})

const VIMEO = `<!doctype html>
<html><head>
  <meta property="og:title" content="Necromancer Isekai Anime Streams New Trailer">
  <meta property="og:image" content="https://cdn.animenewsnetwork.com/thumbnails/crop600x315/necromancer.jpg">
</head>
<body>
  <div class="KonaBody">
    <div class="meat">
      <p>The staff for the Necromancer Isekai anime began streaming a second trailer on Friday, ahead of the series premiere next month.</p>
      <iframe src="https://player.vimeo.com/video/123456789?h=abc123def" title="Trailer"></iframe>
      <p>The series adapts Nazuna Miki and Kaito Shibano's light novels and stars Maaya Uchida as Matteo, with Masahiko Komino directing at I-a-unch BOX.</p>
    </div>
  </div>
</body></html>`

describe("Vimeo in the body", () => {
  it("keeps the player and its unlisted hash", () => {
    const result = extractArticle(VIMEO, "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.data.media ?? []).toHaveLength(1)
    expect((result.data.media ?? [])[0]).toMatchObject({
      kind: "video",
      provider: "vimeo",
      id: "123456789",
      hash: "abc123def",
    })
  })
})

function articleWithFigures(figures: string): string {
  return `<!doctype html>
<html><head>
  <meta property="og:title" content="Necromancer Isekai Reveals Key Visuals">
  <meta property="og:image" content="https://cdn.animenewsnetwork.com/thumbnails/crop600x315/necromancer.jpg">
</head>
<body>
  <div class="KonaBody">
    <div class="meat">
      <p>The staff for the Necromancer Isekai anime revealed key visuals on Monday, one for each of the show's main characters.</p>
      ${figures}
      <p>The series premieres in January and stars Maaya Uchida, with Masahiko Komino directing at I-a-unch BOX.</p>
    </div>
  </div>
</body></html>`
}

const FIVE = Array.from(
  { length: 5 },
  (_unused, index) => `<figure><img src="//cdn.animenewsnetwork.com/inline/kv${index + 1}.jpg" alt="Key visual ${index + 1}"></figure>`,
).join("")

describe("galleries", () => {
  it("turns consecutive figures into one gallery and keeps every picture", () => {
    const result = extractArticle(articleWithFigures(FIVE), "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const media = result.data.media ?? []
    expect(media).toHaveLength(1)
    expect(media[0].kind).toBe("gallery")
    expect(media[0].items).toHaveLength(5)
    expect(media[0].items?.[4].src).toBe("https://cdn.animenewsnetwork.com/inline/kv5.jpg")
  })

  it("has no ceiling on how many pictures it takes in", () => {
    const many = Array.from(
      { length: 14 },
      (_unused, index) => `<figure><img src="//cdn.animenewsnetwork.com/inline/p${index}.jpg" alt="Picture ${index}"></figure>`,
    ).join("")
    const result = extractArticle(articleWithFigures(many), "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const media = result.data.media ?? []
    const pictures = media.flatMap((item) => (item.kind === "gallery" ? item.items ?? [] : item.kind === "image" ? [item] : []))
    expect(pictures).toHaveLength(14)
  })
})

function articleWith(blocks: string) {
  return `<!doctype html>
<html><head>
  <meta property="og:title" content="Necromancer Isekai Anime Reveals Cast and Staff">
  <meta property="og:image" content="https://cdn.animenewsnetwork.com/thumbnails/crop600x315/necromancer.jpg">
</head>
<body>
  <div class="KonaBody">
    <div class="meat">
      ${blocks}
    </div>
  </div>
</body></html>`
}

describe("social embeds in the body", () => {
  it("keeps a tweet and never treats its words as our copy", () => {
    const html = articleWith(`
      <p>The studio shared the news on its own account shortly after the announcement went out on Friday afternoon.</p>
      <blockquote class="twitter-tweet"><p lang="en">We are delighted to confirm the new season is in production and coming soon to everyone.</p>&mdash; Studio Account (@studio) <a href="https://twitter.com/studio/status/1234567890123?ref_src=twsrc%5Etfw">December 14, 2026</a></blockquote>
      <p>The series adapts Nazuna Miki and Kaito Shibano's light novels, with Masahiko Komino directing at I-a-unch BOX next year.</p>
    `)
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.data.media ?? []).toHaveLength(1)
    expect((result.data.media ?? [])[0]).toMatchObject({ kind: "video", provider: "x", id: "1234567890123" })
    expect(result.data.paragraphs.join(" ")).not.toContain("delighted to confirm")
  })

  it("keeps an Instagram post from its iframe", () => {
    const html = articleWith(`
      <p>The official account posted a first look at the character designs on Wednesday morning in Japan.</p>
      <iframe src="https://www.instagram.com/p/Cx1y2Z3aBcD/embed" title="Post"></iframe>
      <p>The series adapts Nazuna Miki and Kaito Shibano's light novels, with Masahiko Komino directing at I-a-unch BOX next year.</p>
    `)
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect((result.data.media ?? [])[0]).toMatchObject({ kind: "video", provider: "instagram", id: "Cx1y2Z3aBcD" })
  })
})

describe("audio in the body", () => {
  it("keeps an audio file and a podcast episode", () => {
    const html = articleWith(`
      <p>The studio also published the full interview as a podcast episode on Monday morning.</p>
      <audio controls src="https://cdn.animenewsnetwork.com/audio/interview.mp3"></audio>
      <iframe src="https://open.spotify.com/embed/episode/4rOoJ6Egrf8K2IrywzwOMk" title="Episode"></iframe>
      <p>The series adapts Nazuna Miki and Kaito Shibano's light novels, with Masahiko Komino directing at I-a-unch BOX next year.</p>
    `)
    const result = extractArticle(html, "https://www.animenewsnetwork.com/news/x/.1")
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const media = result.data.media ?? []
    expect(media).toHaveLength(2)
    expect(media[0]).toMatchObject({ kind: "audio", provider: "audio", src: "https://cdn.animenewsnetwork.com/audio/interview.mp3" })
    expect(media[1]).toMatchObject({ kind: "audio", provider: "spotify", src: "https://open.spotify.com/episode/4rOoJ6Egrf8K2IrywzwOMk" })
  })
})
