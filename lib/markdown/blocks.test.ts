import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { LegacyPostMarkdown } from "@/components/blog/post-markdown"
import { isCalloutKind, remarkArticleBlocks } from "./blocks"

const render = (markdown: string) => renderToStaticMarkup(createElement(LegacyPostMarkdown, { markdown }))

describe("remarkArticleBlocks", () => {
  it("is a function a markdown pipeline can use", () => {
    expect(typeof remarkArticleBlocks()).toBe("function")
  })
})

describe("a callout in a news body", () => {
  it("becomes a box with its title", () => {
    const html = render("Lead paragraph.\n\n:::update New date\nThe premiere moves to April 2.\n:::\n\nAfter.")
    expect(html).toContain('data-callout="update"')
    expect(html).toContain("New date")
    expect(html).toContain("The premiere moves to April 2.")
    expect(html).not.toContain(":::")
  })

  it("falls back to the kind's label when there is no title", () => {
    const html = render(":::correction\nIt aired on March 5, not March 6.\n:::")
    expect(html).toContain('data-callout="correction"')
    expect(html).toContain("Correction")
  })

  it("keeps markdown inside the box", () => {
    const html = render(":::note\n- one\n- two\n:::")
    expect(html).toContain("<ul>")
    expect(html).toContain("<li>one</li>")
  })

  it("closes at the end of the body when the marker is missing", () => {
    const html = render(":::warning\nStill open.\n\nAnother paragraph.")
    expect(html).toContain('data-callout="warning"')
    expect(html).toContain("Another paragraph.")
  })

  it("works with blank lines around the block too", () => {
    const html = render("Lead.\n\n:::note\n\nBoxed.\n\n:::\n\nAfter.")
    expect(html).toContain('data-callout="note"')
    expect(html).toContain("Boxed.")
    expect(html).not.toContain(":::")
  })

  it("keeps emphasis and links inside the box", () => {
    const html = render(":::update Release\n*Golden Kamuy* moves to [April 2](https://example.com).\n:::")
    expect(html).toContain("<em>Golden Kamuy</em>")
    expect(html).toContain('href="https://example.com"')
  })

  it("closes after a list written inside the box", () => {
    const html = render(
      ":::update Dates\n- Streaming: Crunchyroll\n- Broadcast: Tokyo MX\n:::\n\nAfter the box.",
    )
    expect(html).toContain('data-callout="update"')
    expect(html).not.toContain(":::")
    // The paragraph after the box belongs to the article, not the box.
    expect(html).toMatch(/<\/aside>\s*<p>After the box/)
  })

  it("leaves an unknown kind as plain text", () => {
    const html = render(":::sidebar\nNot a box.\n:::")
    expect(html).not.toContain("data-callout")
    expect(html).toContain(":::sidebar")
  })

  it("does not turn a lone colon run into a box", () => {
    const html = render("Time 12:::30 is not a marker.")
    expect(html).not.toContain("data-callout")
  })
})

describe("a pull quote", () => {
  it("becomes a quotation with its attribution", () => {
    const html = render("Lead.\n\n:::quote Hayao Miyazaki, director\nAnimation is not a genre for kids.\n:::\n\nAfter.")
    expect(html).toContain('data-pullquote="true"')
    expect(html).toContain("Animation is not a genre for kids.")
    expect(html).toContain("Hayao Miyazaki, director")
    expect(html).not.toContain(":::")
  })

  it("draws without an attribution when none is given", () => {
    const html = render(":::quote\nJust the words.\n:::")
    expect(html).toContain('data-pullquote="true"')
    expect(html).not.toContain("figcaption")
  })

  it("keeps emphasis and several paragraphs", () => {
    const html = render(":::quote Studio\nFirst *line*.\n\nSecond line.\n:::")
    expect(html).toContain("<em>line</em>")
    expect(html.match(/<p>/g)?.length).toBeGreaterThanOrEqual(2)
  })

  it("leaves a normal blockquote alone", () => {
    const html = render("> An ordinary quotation in the copy.")
    expect(html).toContain("<blockquote>")
    expect(html).not.toContain("data-pullquote")
  })
})

describe("isCalloutKind", () => {
  it("accepts the four kinds and nothing else", () => {
    expect(["note", "update", "warning", "correction"].every(isCalloutKind)).toBe(true)
    expect(isCalloutKind("sidebar")).toBe(false)
    expect(isCalloutKind(undefined)).toBe(false)
  })
})
