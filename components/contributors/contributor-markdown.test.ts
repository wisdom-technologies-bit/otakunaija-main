import { describe, expect, it } from "vitest"
import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { ContributorMarkdown } from "./contributor-markdown"

function render(markdown: string): string {
  return renderToStaticMarkup(createElement(ContributorMarkdown, { markdown }))
}

/**
 * These are the XSS cases the brief asks for. Each one asserts on the rendered
 * HTML, which is what a browser would receive.
 */
describe("ContributorMarkdown security", () => {
  it("drops a script tag", () => {
    const html = render('Before\n\n<script>alert("xss")</script>\n\nAfter')
    expect(html).not.toContain("<script")
    expect(html).not.toContain("alert")
    expect(html).toContain("Before")
    expect(html).toContain("After")
  })

  it("drops an onerror attribute from raw HTML images", () => {
    const html = render('<img src="x" onerror="alert(1)">')
    expect(html).not.toContain("onerror")
    expect(html).not.toContain("<img")
  })

  it("drops javascript: and data: link targets", () => {
    const js = render("[click](javascript:alert(1))")
    expect(js).not.toContain("javascript:")
    expect(js).toContain("click")

    const data = render("[click](data:text/html;base64,PHNjcmlwdD5hbGVydCgxKTwvc2NyaXB0Pg==)")
    expect(data).not.toContain("data:text/html")
  })

  it("drops an iframe", () => {
    const html = render('<iframe src="https://evil.example"></iframe>')
    expect(html).not.toContain("<iframe")
    expect(html).not.toContain("evil.example")
  })

  it("drops a style tag and style attributes", () => {
    const html = render('<style>body{display:none}</style>\n\n<p style="color:red">raw html block</p>\n\nmarkdown text')
    expect(html).not.toContain("<style")
    expect(html).not.toContain("display:none")
    expect(html).not.toContain("style=")
    // Raw HTML blocks are dropped entirely; real markdown still renders.
    expect(html).not.toContain("raw html block")
    expect(html).toContain("markdown text")
  })

  it("drops an SVG payload", () => {
    const html = render('<svg onload="alert(1)"><circle r="10"></circle></svg>')
    expect(html).not.toContain("<svg")
    expect(html).not.toContain("onload")
  })

  it("sees through an HTML-entity protocol trick", () => {
    const html = render("[x](&#106;avascript:alert(1))")
    expect(html).not.toContain("javascript:")
  })

  it("replaces spoofed link text with the real destination", () => {
    const html = render("[https://otakunaija.name.ng](https://evil.example/phish)")
    expect(html).toContain("https://evil.example/phish")
    // The visible text must not claim to be our own domain while linking away.
    expect(html).not.toContain(">https://otakunaija.name.ng<")
  })

  it("marks external links nofollow ugc noopener and opens them in a new tab", () => {
    const html = render("[source](https://example.com/report)")
    expect(html).toContain('rel="nofollow ugc noopener"')
    expect(html).toContain('target="_blank"')
  })

  it("keeps internal links in the same tab without rel", () => {
    const html = render("[our post](/blog/other)")
    expect(html).toContain('href="/blog/other"')
    expect(html).not.toContain("target=")
  })

  it("renders an image from our Cloudinary cloud", () => {
    const html = render("![alt](https://res.cloudinary.com/demo/image/upload/a.jpg)")
    expect(html).toContain("<img")
    expect(html).toContain("res.cloudinary.com")
    expect(html).toContain('loading="lazy"')
  })

  it("drops an image from any other host", () => {
    const html = render("![alt](https://evil.example/a.jpg)")
    expect(html).not.toContain("evil.example")
    expect(html).not.toContain("<img")
  })

  it("keeps ordinary formatting", () => {
    const html = render("## Heading\n\n**bold** and _italic_\n\n- one\n- two\n\n> quote\n\n| a | b |\n| - | - |\n| 1 | 2 |")
    expect(html).toContain("<h2>Heading</h2>")
    expect(html).toContain("<strong>bold</strong>")
    expect(html).toContain("<em>italic</em>")
    expect(html).toContain("<li>one</li>")
    expect(html).toContain("<blockquote>")
    expect(html).toContain("<table>")
  })
})
