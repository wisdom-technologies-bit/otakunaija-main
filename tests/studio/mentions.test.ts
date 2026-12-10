import { describe, expect, it } from "vitest"
import { collectMentions, mentionedEntityIds, stripMentions } from "@/lib/studio/mentions"
import { mentionFindings, mentionSuggestions } from "@/lib/studio/checks/mentions"
import { docToMarkdown } from "@/lib/studio/serialize-markdown"
import { validateStudioDoc } from "@/lib/studio/validate"
import { normalizeDoc } from "@/lib/studio/normalize"

/**
 * Mentions in the document.
 *
 * The document stores an ID, never a URL, so these tests care about three
 * things: the ID survives validation and normalisation, the label survives the
 * markdown fallback, and a mention of something no longer public is stripped to
 * plain text rather than leaving a dead link in a live article.
 */
const mention = (entityId: number, label: string) => ({
  type: "entityMention",
  attrs: { entityId, label },
})

const doc = (...content: unknown[]) => ({ type: "doc", content }) as never

const paragraph = (...content: unknown[]) => ({ type: "paragraph", content })

const text = (value: string) => ({ type: "text", text: value })

describe("mentions in the document", () => {
  it("survives validation and keeps its id", () => {
    const input = doc(paragraph(text("I watched "), mention(42, "Frieren"), text(" twice.")))
    const result = validateStudioDoc(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(mentionedEntityIds(result.doc)).toEqual([42])
  })

  it("rejects an id that is not a positive integer", () => {
    const result = validateStudioDoc(doc(paragraph(mention(0, "Nobody"))))
    expect(result.ok).toBe(false)
  })

  it("rejects a label that is missing", () => {
    const result = validateStudioDoc(doc(paragraph({ type: "entityMention", attrs: { entityId: 7 } })))
    expect(result.ok).toBe(false)
  })

  it("counts repeats and remembers the first position", () => {
    const input = doc(
      paragraph(text("A "), mention(1, "One")),
      paragraph(text("B "), mention(1, "One"), text(" and "), mention(2, "Two")),
    )
    const mentions = collectMentions(input)
    expect(mentions.find((m) => m.entityId === 1)).toMatchObject({ count: 2 })
    expect(mentions.find((m) => m.entityId === 2)).toMatchObject({ count: 1 })
    const first = mentions.find((m) => m.entityId === 1)!
    const second = mentions.find((m) => m.entityId === 2)!
    expect(first.firstPosition).toBeLessThan(second.firstPosition)
  })

  it("serialises to the label, with no slug baked into markdown", () => {
    const input = doc(paragraph(text("I watched "), mention(42, "Frieren"), text(" twice.")))
    const markdown = docToMarkdown(normalizeDoc(input) as never)
    expect(markdown).toContain("Frieren")
    expect(markdown).not.toContain("/topics/")
    expect(markdown).not.toContain("42")
  })

  it("strips a mention that is no longer allowed, keeping its words", () => {
    const input = doc(paragraph(text("I watched "), mention(42, "Frieren"), text(" twice.")))
    const stripped = stripMentions(input, new Set<number>()) as { content: { content?: { type: string; text?: string }[] }[] }
    const inline = stripped.content[0].content ?? []
    expect(inline.some((node) => node.type === "entityMention")).toBe(false)
    expect(inline.map((node) => node.text ?? "").join("")).toBe("I watched Frieren twice.")
  })
})

describe("mention guardrails", () => {
  const context = {
    knownEntities: [
      { id: 42, type: "anime", name: "Frieren: Beyond Journey's End", terms: ["Frieren"] },
      { id: 43, type: "anime", name: "Chainsaw Man", terms: ["Chainsaw Man"] },
    ],
    entityStatusById: { 42: "active", 43: "hidden" },
  }

  it("suggests linking a name that is only plain text", () => {
    const input = doc(paragraph(text("Frieren is worth your time.")))
    const suggestions = mentionSuggestions(input, context)
    expect(suggestions.map((s) => s.entityId)).toEqual([42])
  })

  it("does not suggest a name that is already linked", () => {
    const input = doc(paragraph(mention(42, "Frieren"), text(" is worth your time.")))
    expect(mentionSuggestions(input, context)).toEqual([])
  })

  it("warns about a mention of something hidden", () => {
    const input = doc(paragraph(mention(43, "Chainsaw Man")))
    const findings = mentionFindings(input, context)
    expect(findings.some((finding) => finding.id === "mention-stale" && finding.severity === "warn")).toBe(true)
  })

  it("is silent when it has no entity list to compare against", () => {
    const input = doc(paragraph(text("Frieren is worth your time.")))
    expect(mentionFindings(input, {})).toEqual([])
    expect(mentionSuggestions(input, {})).toEqual([])
  })
})
