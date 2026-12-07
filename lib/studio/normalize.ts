/**
 * Document normalisation.
 *
 * The editor, the markdown importer and a paste from Google Docs all produce
 * slightly different JSON for the same content: a link with `title: null`, an
 * image with `width: null`, a table cell carrying `align: null`. ProseMirror
 * treats those as identical to "attribute absent", but a strict validator does
 * not, and rejecting a writer's article because TipTap emitted a null title is a
 * bug, not a security control.
 *
 * So every document is normalised BEFORE it is validated, and again when stored
 * JSON is read back. Normalisation only removes information the schema already
 * treats as absent:
 *
 *   1. an attribute whose value is null, undefined or "" is dropped
 *   2. an attribute equal to its schema default is dropped
 *   3. strings are trimmed
 *   4. an attribute object that ends up empty is dropped
 *   5. marks that end up with no attributes lose their `attrs`
 *
 * It never adds, renames or coerces an attribute, so a genuinely unknown
 * attribute still reaches the validator and is still rejected.
 */

import { studioSchema } from "./schema"

type JsonRecord = Record<string, unknown>

export type JsonNode = {
  type?: string
  attrs?: JsonRecord
  content?: JsonNode[]
  marks?: { type?: string; attrs?: JsonRecord }[]
  text?: string
}

function isPlainObject(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/** The schema's own defaults, read once, so normalisation cannot drift from it. */
const NODE_DEFAULTS: Record<string, Record<string, unknown>> = (() => {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [name, nodeType] of Object.entries(studioSchema.nodes)) {
    const spec = nodeType.spec.attrs
    if (!spec) continue
    const defaults: Record<string, unknown> = {}
    for (const [attr, config] of Object.entries(spec)) {
      defaults[attr] = (config as { default?: unknown })?.default
    }
    out[name] = defaults
  }
  return out
})()

const MARK_DEFAULTS: Record<string, Record<string, unknown>> = (() => {
  const out: Record<string, Record<string, unknown>> = {}
  for (const [name, markType] of Object.entries(studioSchema.marks)) {
    const spec = markType.spec.attrs
    if (!spec) continue
    const defaults: Record<string, unknown> = {}
    for (const [attr, config] of Object.entries(spec)) {
      defaults[attr] = (config as { default?: unknown })?.default
    }
    out[name] = defaults
  }
  return out
})()

function equal(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((item, index) => equal(item, b[index]))
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a)
    const keysB = Object.keys(b)
    return keysA.length === keysB.length && keysA.every((key) => equal(a[key], b[key]))
  }
  return false
}

function normaliseAttrs(attrs: unknown, defaults: Record<string, unknown> | undefined): JsonRecord | undefined {
  if (!isPlainObject(attrs)) return undefined
  const out: JsonRecord = {}
  for (const [key, rawValue] of Object.entries(attrs)) {
    let value = rawValue
    if (value === null || value === undefined) continue
    if (typeof value === "string") {
      value = value.trim()
      if (value === "") continue
    }
    if (defaults && key in defaults && equal(value, defaults[key])) continue
    out[key] = value
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/** Normalises one node tree in place-free fashion. Returns a new object. */
export function normalizeDoc<T = JsonRecord>(input: T): T {
  if (!isPlainObject(input)) return input

  const node = input as JsonNode
  const out: JsonNode = {}

  for (const [key, value] of Object.entries(node)) {
    if (key === "attrs") {
      const attrs = normaliseAttrs(value, node.type ? NODE_DEFAULTS[node.type] : undefined)
      if (attrs) out.attrs = attrs
      continue
    }
    if (key === "marks" && Array.isArray(value)) {
      const marks = value
        .filter((mark): mark is { type?: string; attrs?: JsonRecord } => isPlainObject(mark))
        .map((mark) => {
          const attrs = normaliseAttrs(mark.attrs, mark.type ? MARK_DEFAULTS[mark.type] : undefined)
          return attrs ? { type: mark.type, attrs } : { type: mark.type }
        })
      if (marks.length > 0) out.marks = marks
      continue
    }
    if (key === "content" && Array.isArray(value)) {
      out.content = value.map((child) => normalizeDoc(child as JsonRecord)) as JsonNode[]
      continue
    }
    if (key === "text" && typeof value === "string") {
      out.text = value
      continue
    }
    ;(out as JsonRecord)[key] = value
  }

  return out as T
}

/**
 * Normalises a document read from the database.
 *
 * Old studio drafts were written before link `title` was allowed, and before
 * this pass existed, so they can carry `title: null`. Normalising on read means
 * a contributor can submit a draft they wrote weeks ago without touching it.
 * Anything unreadable is returned untouched: the validator then reports it
 * properly instead of this function hiding it.
 */
export function normalizeStoredDoc(input: unknown): unknown {
  if (input === null || input === undefined) return input
  try {
    return normalizeDoc(input as JsonRecord)
  } catch {
    return input
  }
}
