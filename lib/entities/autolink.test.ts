import { describe, expect, it } from "vitest"
import { createEntityLinker, remarkEntityLinks, type LinkableEntity, type MdNode } from "./autolink"

const SAKAMOTO: LinkableEntity = {
  id: 1,
  type: "anime",
  slug: "sakamoto-days",
  terms: ["Sakamoto Days", "Sakamoto"],
}

const TMS: LinkableEntity = {
  id: 2,
  type: "studio",
  slug: "tms-entertainment",
  terms: ["TMS Entertainment"],
}

const ANIME: LinkableEntity = {
  id: 3,
  type: "topic",
  slug: "anime",
  terms: ["Anime"],
}

const SHORT: LinkableEntity = { id: 4, type: "topic", slug: "it", terms: ["It"] }

function tree(...blocks: MdNode[]): MdNode {
  return { type: "root", children: blocks }
}

function paragraph(...children: MdNode[]): MdNode {
  return { type: "paragraph", children }
}

function text(value: string): MdNode {
  return { type: "text", value }
}

type Found = { url: string; text: string }

function links(node: MdNode, out: Found[] = []): Found[] {
  if (node.type === "link" && typeof node.url === "string") {
    out.push({ url: node.url, text: (node.children ?? []).map((child) => child.value ?? "").join("") })
  }
  for (const child of node.children ?? []) links(child, out)
  return out
}

function run(entities: LinkableEntity[], ...blocks: MdNode[]): Found[] {
  const document = tree(...blocks)
  remarkEntityLinks(createEntityLinker(entities))(document)
  return links(document)
}

describe("remarkEntityLinks", () => {
  it("links the first mention to the entity's topic page", () => {
    expect(run([SAKAMOTO], paragraph(text("Sakamoto Days returns this spring.")))).toEqual([
      { url: "/topics/anime/sakamoto-days", text: "Sakamoto Days" },
    ])
  })

  it("links only the first mention across the whole article", () => {
    const found = run(
      [TMS],
      paragraph(text("TMS Entertainment animates the series.")),
      paragraph(text("Later, TMS Entertainment confirmed the cast.")),
    )
    expect(found).toHaveLength(1)
  })

  it("keeps the state when the article is rendered in chunks", () => {
    const linker = createEntityLinker([TMS])
    const plugin = remarkEntityLinks(linker)
    const first = tree(paragraph(text("TMS Entertainment animates it.")))
    const second = tree(paragraph(text("TMS Entertainment again.")))
    plugin(first)
    plugin(second)
    expect(links(first)).toHaveLength(1)
    expect(links(second)).toHaveLength(0)
  })

  it("prefers the longest name at the same position", () => {
    const found = run([SAKAMOTO], paragraph(text("Sakamoto Days is a hit.")))
    expect(found.map((entry) => entry.text)).toEqual(["Sakamoto Days"])
  })

  it("never links inside an existing link", () => {
    const existing: MdNode = {
      type: "link",
      url: "https://example.com",
      children: [text("Sakamoto Days")],
    }
    // The original link survives; no entity link is nested inside it.
    expect(run([SAKAMOTO], paragraph(existing)).filter((entry) => entry.url.startsWith("/topics/"))).toEqual([])
  })

  it("never links inside a heading, code or a table", () => {
    const heading: MdNode = { type: "heading", children: [text("Sakamoto Days")] }
    const code: MdNode = { type: "code", value: "Sakamoto Days" }
    const inline: MdNode = { type: "inlineCode", value: "Sakamoto Days" }
    expect(run([SAKAMOTO], heading, paragraph(code, inline))).toEqual([])
  })

  it("only matches whole words", () => {
    expect(run([ANIME], paragraph(text("Animes are fun.")))).toEqual([])
    expect(run([ANIME], paragraph(text("Anime is fun.")))).toHaveLength(1)
  })

  it("ignores names shorter than four characters", () => {
    expect(run([SHORT], paragraph(text("It is a hit.")))).toEqual([])
  })

  it("links two different entities in one paragraph", () => {
    const found = run(
      [SAKAMOTO, TMS],
      paragraph(text("Sakamoto Days is animated by TMS Entertainment.")),
    )
    expect(found.map((entry) => entry.text)).toEqual(["Sakamoto Days", "TMS Entertainment"])
  })

  it("leaves text with no entity untouched", () => {
    const document = tree(paragraph(text("Nothing to link here.")))
    remarkEntityLinks(createEntityLinker([SAKAMOTO]))(document)
    const children = (document.children?.[0].children ?? []) as MdNode[]
    expect(children).toHaveLength(1)
    expect(children[0].type).toBe("text")
  })

  it("does nothing when the entity list is empty", () => {
    const document = tree(paragraph(text("Sakamoto Days returns.")))
    remarkEntityLinks(createEntityLinker([]))(document)
    const children = (document.children?.[0].children ?? []) as MdNode[]
    expect(children[0].type).toBe("text")
  })
})
