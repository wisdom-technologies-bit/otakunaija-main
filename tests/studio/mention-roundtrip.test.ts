import { describe, expect, it } from "vitest"
import { docToMarkdown, markdownToDoc } from "@/lib/studio/serialize-markdown"
import { convertTopicLinksInDoc, normaliseTopicHref, topicHref } from "@/lib/studio/topic-links"
import { topicLinksInMarkdown } from "@/lib/studio/markdown-projection"

/**
 * Part 1.7: a mention must survive a markdown round trip.
 *
 * Before prompt 54 the projection wrote the label as plain text, so
 * JSON -> markdown -> JSON kept the words and lost the link. Now the projection
 * can emit an absolute topic URL when it is given the entity map, and the import
 * puts the link back as an entityMention when the entity still exists.
 */

const doc = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "We watched " },
        { type: "entityMention", attrs: { entityId: 42, label: "Tokyo Ghoul" } },
        { type: "text", text: " twice." },
      ],
    },
  ],
}

describe("mention markdown round trip", () => {
  it("writes the label when no entity map is supplied (the stored projection)", () => {
    const markdown = docToMarkdown(doc)
    expect(markdown).toContain("We watched Tokyo Ghoul twice.")
    expect(markdown).not.toContain("/topics/")
  })

  it("writes an absolute topic link when the map is supplied (syndication)", () => {
    const markdown = docToMarkdown(doc, {
      entities: { 42: { type: "anime", slug: "tokyo-ghoul", name: "Tokyo Ghoul" } },
    })
    expect(markdown).toContain("[Tokyo Ghoul](https://otakunaija.name.ng/topics/anime/tokyo-ghoul)")
  })

  it("turns a topic link back into a mention on import", () => {
    const markdown = "We watched [Tokyo Ghoul](https://otakunaija.name.ng/topics/anime/tokyo-ghoul) twice."
    const links = new Map([["/topics/anime/tokyo-ghoul", { entityId: 42, label: "Tokyo Ghoul" }]])
    const imported = markdownToDoc(markdown, { topicLinks: links }) as {
      content: { content?: { type: string; attrs?: Record<string, unknown> }[] }[]
    }
    const inline = imported.content[0].content ?? []
    const mention = inline.find((node) => node.type === "entityMention")
    expect(mention?.attrs).toEqual({ entityId: 42, label: "Tokyo Ghoul" })
  })

  it("keeps an unresolvable topic link as a link, never deleting the words", () => {
    const markdown = "See [Gone Show](/topics/anime/gone-show)."
    const imported = markdownToDoc(markdown, { topicLinks: new Map() }) as {
      content: { content?: { type: string; text?: string; marks?: { type: string }[] }[] }[]
    }
    const inline = imported.content[0].content ?? []
    const text = inline.find((node) => node.text === "Gone Show")
    expect(text).toBeDefined()
    expect(text?.marks?.[0]?.type).toBe("link")
  })

  it("normalises every form of topic address", () => {
    expect(normaliseTopicHref("/topics/anime/tokyo-ghoul")).toBe("/topics/anime/tokyo-ghoul")
    expect(normaliseTopicHref("https://otakunaija.name.ng/topics/anime/tokyo-ghoul")).toBe("/topics/anime/tokyo-ghoul")
    expect(normaliseTopicHref("http://localhost:3000/topics/anime/tokyo-ghoul/")).toBe("/topics/anime/tokyo-ghoul")
    expect(normaliseTopicHref("https://example.com/topics/anime/tokyo-ghoul")).toBe("/topics/anime/tokyo-ghoul")
    expect(normaliseTopicHref("https://example.com/blog/hello")).toBeNull()
    expect(normaliseTopicHref("")).toBeNull()
  })

  it("builds the same absolute URL the reader links to", () => {
    expect(topicHref("anime", "tokyo-ghoul")).toBe("https://otakunaija.name.ng/topics/anime/tokyo-ghoul")
  })

  it("lists the topic links present in a markdown string", () => {
    const markdown = "a [x](/topics/anime/one) b [y](https://otakunaija.name.ng/topics/manga/two) c [z](/blog/nope)"
    expect(topicLinksInMarkdown(markdown)).toEqual(["/topics/anime/one", "/topics/manga/two"])
  })

  it("does not merge two different topics that sit next to each other", () => {
    const input = {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [
            { type: "text", text: "A", marks: [{ type: "link", attrs: { href: "/topics/anime/one" } }] },
            { type: "text", text: "B", marks: [{ type: "link", attrs: { href: "/topics/anime/two" } }] },
          ],
        },
      ],
    }
    const links = new Map([
      ["/topics/anime/one", { entityId: 1, label: "One" }],
      ["/topics/anime/two", { entityId: 2, label: "Two" }],
    ])
    const out = convertTopicLinksInDoc(input, links) as {
      content: { content: { type: string; attrs?: Record<string, unknown> }[] }[]
    }
    const inline = out.content[0].content
    expect(inline.map((node) => node.type)).toEqual(["entityMention", "entityMention"])
    expect(inline[0].attrs?.entityId).toBe(1)
    expect(inline[1].attrs?.entityId).toBe(2)
  })
})
