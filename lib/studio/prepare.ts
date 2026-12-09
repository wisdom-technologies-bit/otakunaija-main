/**
 * Validate, derive and check a studio payload. One place, so the save action,
 * the submit action and the keepalive route cannot disagree about what a valid
 * document is.
 *
 * Not a "use server" module: it is imported by server code only, and keeping it
 * out of the action file lets the route handler use it without going through a
 * server action.
 */

import { docToMarkdown } from "@/lib/studio/serialize-markdown"
import { runChecks, type CheckMeta } from "@/lib/studio/checks"
import { validateStudioDoc, firstIssue } from "@/lib/studio/validate"
import { validOverride } from "@/lib/studio/read-time"

export type StudioPayload = {
  /** JSON string: see the note on StudioEditorPayload. */
  docJson?: string
  title?: string
  excerpt?: string
  category?: string
  tags?: string[]
  coverImage?: string
  coverAlt?: string
  coverCredit?: string
  sources?: { url: string; label: string }[]
  slug?: string
  author?: string
  readTime?: number | null
  featured?: boolean
  trending?: boolean
  /** Admin only: the reason for publishing past a blocking finding. */
  checkOverride?: string
}

export function normaliseMeta(payload: StudioPayload) {
  return {
    title: String(payload.title ?? "").slice(0, 200),
    excerpt: String(payload.excerpt ?? "").slice(0, 400),
    category: String(payload.category ?? "").slice(0, 40),
    tags: Array.isArray(payload.tags) ? payload.tags.slice(0, 12).map((tag) => String(tag).slice(0, 30)) : [],
    coverImage: String(payload.coverImage ?? "").slice(0, 1000),
    coverAlt: String(payload.coverAlt ?? "").slice(0, 300),
    coverCredit: String(payload.coverCredit ?? "").slice(0, 200),
    sources: Array.isArray(payload.sources)
      ? payload.sources.slice(0, 12).map((source) => ({
          url: String(source?.url ?? "").slice(0, 1000),
          label: String(source?.label ?? "").slice(0, 120),
        }))
      : [],
    slug: String(payload.slug ?? "").slice(0, 120),
    author: String(payload.author ?? "").slice(0, 120),
    readTime: validOverride(payload.readTime),
    featured: Boolean(payload.featured),
    trending: Boolean(payload.trending),
  }
}

/** Validates and derives. One place, so save and submit cannot disagree. */
export function parseDoc(docJson: unknown): unknown {
  if (typeof docJson !== "string" || docJson.length === 0) return null
  try {
    return JSON.parse(docJson)
  } catch {
    return null
  }
}

export function prepareStudio(payload: StudioPayload, role: "contributor" | "admin") {
  const parsedDoc = parseDoc(payload.docJson)
  if (parsedDoc === null) {
    return { ok: false as const, message: "The document could not be read. Reload the editor and try again." }
  }
  const validation = validateStudioDoc(parsedDoc)
  if (!validation.ok) {
    const issue = firstIssue(validation)
    return { ok: false as const, message: issue.message, locate: issue.locate }
  }
  const meta = normaliseMeta(payload)
  // The validated document is the NORMALISED one: null/empty/default attributes
  // are gone, so what we store is what the schema actually means.
  const doc = validation.doc
  const markdown = docToMarkdown(doc)
  const checkMeta: CheckMeta = {
    ...meta,
    tags: meta.tags,
    sources: meta.sources,
    role,
  }
  const report = runChecks(doc as never, checkMeta)
  return { ok: true as const, meta, doc, markdown, report, wordCount: validation.wordCount }
}

