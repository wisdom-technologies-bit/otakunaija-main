import { describe, expect, it } from "vitest"
import {
  ANIME_CORNER_FEED_URL,
  cleanAnimeCornerTitle,
  extractAnimeCornerArticle,
  isAnimeCornerNews,
  isAnimeCornerUrl,
  parseAnimeCornerFeed,
} from "./animecorner"

/** Trimmed copy of the real WordPress RSS the feed serves (25 items, CDATA). */
const FEED_XML = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/">
  <channel>
    <title>Anime Corner</title>
    <link>https://animecorner.me</link>
    <item>
      <title>Fall 2026 Anime Rankings – Week 11</title>
      <link>https://animecorner.me/fall-2026-anime-rankings-week-11/</link>
      <dc:creator><![CDATA[Zeerak]]></dc:creator>
      <pubDate>Fri, 18 Dec 2026 12:17:36 GMT</pubDate>
      <category><![CDATA[Rankings]]></category>
      <category><![CDATA[Anime of the Week]]></category>
      <guid>https://animecorner.me/fall-2026-anime-rankings-week-11/</guid>
      <description><![CDATA[Firefly Wedding earns its third win of Fall 2026 in Week 11.]]></description>
    </item>
    <item>
      <title>Witch on the Holy Night Movie Unveils New Key Visual</title>
      <link>https://animecorner.me/witch-on-the-holy-night-movie-unveils-new-key-visual/</link>
      <dc:creator><![CDATA[Ken Pueyo]]></dc:creator>
      <pubDate>Fri, 18 Dec 2026 09:43:44 GMT</pubDate>
      <category><![CDATA[Anime News]]></category>
      <category><![CDATA[News]]></category>
      <guid>https://animecorner.me/witch-on-the-holy-night-movie-unveils-new-key-visual/</guid>
      <description><![CDATA[The movie unveiled a new key visual on Friday.]]></description>
    </item>
    <item>
      <title>Star Tripper Manga Gets Anime in 2027</title>
      <link>https://animecorner.me/star-tripper-manga-gets-anime-in-2027/</link>
      <pubDate>Thu, 17 Dec 2026 13:19:32 GMT</pubDate>
      <category><![CDATA[Manga News]]></category>
      <category><![CDATA[News]]></category>
      <guid>https://animecorner.me/star-tripper-manga-gets-anime-in-2027/</guid>
      <description><![CDATA[The manga will get an anime adaptation in 2027.]]></description>
    </item>
  </channel>
</rss>`

/**
 * Trimmed copy of a real article page: `.entry-content`, lazy pictures whose
 * `src` is a `data:` placeholder, a figcaption, a YouTube wrapper page, a list
 * and a root-relative picture.
 */
const ARTICLE_HTML = `<!doctype html>
<html><head>
  <meta property="og:title" content="Witch on the Holy Night Movie Unveils New Key Visual - Anime Corner" />
  <meta property="og:image" content="https://static.animecorner.me/2026/12/1797586914-cover.png" />
  <meta property="article:published_time" content="2026-12-18T09:43:44+00:00" />
  <title>Witch on the Holy Night Movie Unveils New Key Visual - Anime Corner</title>
</head>
<body>
  <article>
    <h1>Witch on the Holy Night Movie Unveils New Key Visual</h1>
    <div class="entry-content">
      <p>Witch on the Holy Night anime movie unveiled a new key visual and a video revealing the new visual on Friday.</p>
      <figure>
        <div style="position: relative; aspect-ratio: 848 / 1200; max-width: 848px;">
          <a href="https://static.animecorner.me/2026/12/1797586729-key.jpg" data-rel="penci-gallery-image-content">
            <div class="acwp-image-placeholder-container cover-parent">
              <img src="data:image/svg+xml,%3Csvg%20xmlns='http://www.w3.org/2000/svg'%20viewBox='0%200%20848%201200'%3E%3C/svg%3E" data-src="https://static.animecorner.me/2026/12/1797586729-key.jpg" data-srcset="https://static.animecorner.me/2026/12/1797586729-key.jpg 848w" alt="" class="wp-image-223035 penci-lazy" width="848" height="1200" />
            </div>
          </a>
        </div>
        <figcaption class="wp-element-caption"><em>Witch on the Holy Night</em> key visual</figcaption>
      </figure>
      <p>Masaru Takeuchi directs the movie at ufotable, with Hikaru Kondo serving as chief director. The main staff includes character designer Toshihisa Kaiya.</p>
      <p>The main Japanese voice cast reprises their roles from the original visual novel:</p>
      <ul>
        <li><strong>Kumiko Aoki</strong> as Aoko Aozaki</li>
        <li><strong>Haruka Tomatsu</strong> as Alice Kuonji</li>
      </ul>
      <figure>
        <div class="wp-block-embed__wrapper">
          <iframe loading="lazy" title="key visual video" width="500" height="281" src="https://animecorner.me/acwp-direct/youtube-iframe-handler.html?yt_embed=pQz32_PZ8jw" frameborder="0" allowfullscreen></iframe>
        </div>
        <figcaption class="wp-element-caption">Video revealing the new key visual</figcaption>
      </figure>
      <p>The film opens in Japanese theaters in 2026, with Aniplex distributing and the staff returning from the visual novel adaptation.</p>
      <figure><img src="/2026/12/1797500000-relative.jpg" alt="A second visual" /></figure>
    </div>
    <aside class="related"><p>Related posts that must never become body copy.</p></aside>
  </article>
</body></html>`

const URL = "https://animecorner.me/witch-on-the-holy-night-movie-unveils-new-key-visual/"

describe("parseAnimeCornerFeed", () => {
  it("reads titles, links, dates and categories", () => {
    const result = parseAnimeCornerFeed(FEED_XML)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    expect(result.data.items).toHaveLength(3)
    const first = result.data.items[0]
    expect(first.title).toBe("Fall 2026 Anime Rankings – Week 11")
    expect(first.link).toBe("https://animecorner.me/fall-2026-anime-rankings-week-11/")
    expect(first.guid).toBe("https://animecorner.me/fall-2026-anime-rankings-week-11/")
    expect(first.publishedAt).toBe("2026-12-18T12:17:36.000Z")
    expect(first.topics).toEqual(["Rankings", "Anime of the Week"])
  })

  it("rejects a document that is not RSS", () => {
    expect(parseAnimeCornerFeed("<html><body>nope</body></html>")).toEqual({
      ok: false,
      error: "not_an_rss_document",
    })
  })

  it("keeps the feed URL pointed at the public feed", () => {
    expect(ANIME_CORNER_FEED_URL).toBe("https://animecorner.me/feed/")
  })
})

describe("isAnimeCornerNews", () => {
  it("keeps news categories", () => {
    expect(isAnimeCornerNews({ topics: ["Anime News", "News"] })).toBe(true)
    expect(isAnimeCornerNews({ topics: ["Manga News", "News"] })).toBe(true)
    expect(isAnimeCornerNews({ topics: ["Gaming News", "News"] })).toBe(true)
    expect(isAnimeCornerNews({ topics: [] })).toBe(true)
  })

  it("drops the weekly rankings and the editorial lanes", () => {
    expect(isAnimeCornerNews({ topics: ["Rankings", "Anime of the Week"] })).toBe(false)
    expect(isAnimeCornerNews({ topics: ["Editorials"] })).toBe(false)
    expect(isAnimeCornerNews({ topics: ["Reviews"] })).toBe(false)
  })
})

describe("extractAnimeCornerArticle", () => {
  it("reads the entry-content body, not the author box or related strip", () => {
    const result = extractAnimeCornerArticle(ARTICLE_HTML, URL)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const article = result.data
    // og:title carries the publisher's name; the post title must not.
    expect(article.title).toBe("Witch on the Holy Night Movie Unveils New Key Visual")
    expect(article.imageUrl).toBe("https://static.animecorner.me/2026/12/1797586914-cover.png")
    expect(article.text).toContain("ufotable")
    expect(article.text).toContain("Kumiko Aoki as Aoko Aozaki")
    expect(article.text).not.toContain("Related posts")
    expect(article.paragraphs.length).toBeGreaterThanOrEqual(4)
  })

  it("uses the lazy data-src instead of the placeholder, and keeps the caption", () => {
    const result = extractAnimeCornerArticle(ARTICLE_HTML, URL)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const images = (result.data.media ?? []).filter((item) => item.kind === "image")
    expect(images.length).toBeGreaterThanOrEqual(2)
    const keyVisual = images.find((item) => item.kind === "image" && item.src.includes("1797586729-key.jpg"))
    expect(keyVisual).toBeDefined()
    if (keyVisual && keyVisual.kind === "image") {
      expect(keyVisual.src.startsWith("data:")).toBe(false)
      expect(keyVisual.caption).toBe("Witch on the Holy Night key visual")
    }
  })

  it("resolves a root-relative picture against Anime Corner, not ANN", () => {
    const result = extractAnimeCornerArticle(ARTICLE_HTML, URL)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const relative = (result.data.media ?? []).find(
      (item) => item.kind === "image" && item.src.includes("1797500000-relative.jpg"),
    )
    expect(relative?.kind).toBe("image")
    if (relative && relative.kind === "image") {
      expect(relative.src).toBe("https://animecorner.me/2026/12/1797500000-relative.jpg")
    }
  })

  it("turns the wrapper iframe into a YouTube player", () => {
    const result = extractAnimeCornerArticle(ARTICLE_HTML, URL)
    expect(result.ok).toBe(true)
    if (!result.ok) return

    const video = (result.data.media ?? []).find((item) => item.kind === "video")
    expect(video).toBeDefined()
    if (video && video.kind === "video") {
      expect(video.provider).toBe("youtube")
      expect(video.id).toBe("pQz32_PZ8jw")
    }
  })

  it("refuses a page with no usable body", () => {
    expect(extractAnimeCornerArticle("<html><body><p>short</p></body></html>", URL)).toEqual({
      ok: false,
      error: "insufficient_article_text",
    })
    expect(extractAnimeCornerArticle("", URL)).toEqual({ ok: false, error: "empty_article_html" })
  })
})

describe("cleanAnimeCornerTitle", () => {
  it("strips the publisher's name from og:title", () => {
    expect(cleanAnimeCornerTitle("Chainsaw Man Devil Crush Mobile Game Reveals Key Visual - Anime Corner")).toBe(
      "Chainsaw Man Devil Crush Mobile Game Reveals Key Visual",
    )
    expect(cleanAnimeCornerTitle("Star Tripper Manga Gets Anime in 2027 | Anime Corner")).toBe(
      "Star Tripper Manga Gets Anime in 2027",
    )
  })

  it("leaves a title that only mentions the site mid-sentence alone", () => {
    expect(cleanAnimeCornerTitle("Anime Corner Interviews the Director of Blue Box")).toBe(
      "Anime Corner Interviews the Director of Blue Box",
    )
    expect(cleanAnimeCornerTitle(null)).toBeNull()
  })
})

describe("isAnimeCornerUrl", () => {
  it("matches the publication and nothing else", () => {
    expect(isAnimeCornerUrl(URL)).toBe(true)
    expect(isAnimeCornerUrl("https://www.animecorner.me/some-post/")).toBe(true)
    expect(isAnimeCornerUrl("https://www.animenewsnetwork.com/news/2026-12-18/x/.244893")).toBe(false)
    expect(isAnimeCornerUrl("not a url")).toBe(false)
  })
})
