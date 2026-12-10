import { describe, expect, it } from "vitest"
import { validateStudioDoc } from "@/lib/studio/validate"
import { normalizeDoc } from "@/lib/studio/normalize"
import { docToMarkdown } from "@/lib/studio/serialize-markdown"
import { runChecks } from "@/lib/studio/checks"

/**
 * The three Stage 3 layout blocks.
 *
 * Each holds structured data in attrs. What matters is that the server accepts
 * exactly the shape the editor produces, refuses the shapes it cannot render,
 * and that markdown gets something readable, because RSS and the newsletter
 * never see the JSON.
 */
const meta = {
  title: "A title long enough to pass the checks",
  excerpt: "An excerpt that is long enough to be useful to a reader who is deciding whether to read on.",
  category: "News",
  tags: ["anime"],
  coverImage: "https://res.cloudinary.com/demo/image/upload/v1/cover.jpg",
  coverAlt: "A cover",
  sources: [],
  role: "contributor" as const,
}

const doc = (...content: unknown[]) => ({ type: "doc", content }) as never

const infobox = (rows: unknown[], title = "At a glance") => ({
  type: "infobox",
  attrs: { title, entityId: 0, rows },
})

const timeline = (items: unknown[]) => ({ type: "timeline", attrs: { title: "Broadcast history", items } })

const comparison = (columns: unknown[], rows: unknown[]) => ({
  type: "comparison",
  attrs: { title: "Two shows", columns, rows },
})

const para = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] })

describe("infobox", () => {
  it("accepts label/value rows", () => {
    const result = validateStudioDoc(doc(infobox([{ label: "Studio", value: "Madhouse" }])))
    expect(result.ok).toBe(true)
  })

  it("refuses more than twelve rows", () => {
    const rows = Array.from({ length: 13 }, (_, index) => ({ label: `L${index}`, value: "v" }))
    expect(validateStudioDoc(doc(infobox(rows))).ok).toBe(false)
  })

  it("refuses a row that is not a label and a value", () => {
    expect(validateStudioDoc(doc(infobox([{ label: "Studio" }]))).ok).toBe(false)
  })

  it("reaches markdown as a readable list", () => {
    const markdown = docToMarkdown(normalizeDoc(doc(infobox([{ label: "Studio", value: "Madhouse" }]))) as never)
    expect(markdown).toContain("**Studio:** Madhouse")
  })
})

describe("timeline", () => {
  it("accepts dated entries", () => {
    const result = validateStudioDoc(doc(timeline([{ date: "2024-04", label: "Season one", detail: "Twelve episodes" }])))
    expect(result.ok).toBe(true)
  })

  it("refuses an entry with no date", () => {
    expect(validateStudioDoc(doc(timeline([{ label: "Season one" }]))).ok).toBe(false)
  })

  it("keeps order in markdown", () => {
    const markdown = docToMarkdown(
      normalizeDoc(
        doc(timeline([{ date: "2024-04", label: "Season one" }, { date: "2025-01", label: "Season two" }])),
      ) as never,
    )
    expect(markdown.indexOf("2024-04")).toBeLessThan(markdown.indexOf("2025-01"))
  })
})

describe("comparison", () => {
  it("accepts a table that lines up", () => {
    const result = validateStudioDoc(
      doc(comparison(["Frieren", "Chainsaw Man"], [{ label: "Episodes", values: ["28", "12"] }])),
    )
    expect(result.ok).toBe(true)
  })

  it("refuses a row that does not line up with the columns", () => {
    expect(validateStudioDoc(doc(comparison(["A", "B"], [{ label: "Episodes", values: ["28"] }]))).ok).toBe(false)
  })

  it("refuses a single column, because a comparison needs two things", () => {
    expect(validateStudioDoc(doc(comparison(["A"], [{ label: "Episodes", values: ["28"] }]))).ok).toBe(false)
  })

  it("reaches markdown as a table", () => {
    const markdown = docToMarkdown(
      normalizeDoc(doc(comparison(["A", "B"], [{ label: "Episodes", values: ["28", "12"] }]))) as never,
    )
    expect(markdown).toContain("| Episodes | 28 | 12 |")
  })
})

describe("the blocks in a real document", () => {
  it("validates and produces checks without blocking", () => {
    const input = doc(
      para("An opening paragraph that says enough to be a paragraph."),
      infobox([{ label: "Studio", value: "Madhouse" }]),
      timeline([{ date: "2024-04", label: "Season one" }]),
      comparison(["A", "B"], [{ label: "Episodes", values: ["28", "12"] }]),
    )
    const result = validateStudioDoc(input)
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const report = runChecks(result.doc, meta)
    expect(report.findings.some((finding) => finding.id.startsWith("bad_") || finding.id.includes("infobox"))).toBe(false)
  })
})
