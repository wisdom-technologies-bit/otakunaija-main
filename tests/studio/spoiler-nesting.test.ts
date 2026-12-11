import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { validateStudioDoc } from "@/lib/studio/validate"
import { docToMarkdown } from "@/lib/studio/serialize-markdown"
import { normalizeDoc } from "@/lib/studio/normalize"

/**
 * Spoilers, including one inside another.
 *
 * The block already rendered as a native <details>. What was missing is that a
 * nested spoiler looked exactly like its parent, so a reader could not tell
 * which summary belonged to which level. These tests hold the three things that
 * make nesting usable: the document accepts it, markdown keeps both labels, and
 * the reader styles the inner one differently.
 */
const spoiler = (...content: unknown[]) => ({ type: "spoilerBlock", attrs: { label: "Spoiler" }, content })
const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })
const doc = (...content: unknown[]) => ({ type: "doc", content }) as never

describe("nested spoilers", () => {
  it("validates a spoiler inside a spoiler", () => {
    const input = doc(spoiler(para("Outer words."), { ...spoiler(para("Inner words.")), attrs: { label: "Ending" } }))
    expect(validateStudioDoc(input).ok).toBe(true)
  })

  it("keeps both labels in the markdown fallback", () => {
    const markdown = docToMarkdown(
      normalizeDoc(doc(spoiler(para("Outer words."), { ...spoiler(para("Inner words.")), attrs: { label: "Ending" } }))) as never,
    )
    expect(markdown).toContain("Spoiler: Spoiler")
    expect(markdown).toContain("Spoiler: Ending")
    expect(markdown).toContain("Inner words.")
  })

  it("renders the reader's spoiler with the nesting hook", () => {
    const source = readFileSync("components/studio/render/spoiler-reveal.tsx", "utf8")
    expect(source).toContain("data-spoiler")
    // Native <details> is the accessibility guarantee: keyboard, no JS.
    expect(source).toContain("<details")
    expect(source).toContain("<summary")
  })

  it("styles a nested spoiler differently from its parent", () => {
    const css = readFileSync("app/globals.css", "utf8")
    expect(css).toMatch(/details\[data-spoiler\] details\[data-spoiler\]/)
  })
})
