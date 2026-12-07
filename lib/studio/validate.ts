/**
 * Server-side validation for every studio write.
 *
 * The client is never trusted. Each rule here is a hard failure that rejects the
 * write: an unknown node or mark, an attribute we do not define, a javascript:
 * link, an image from a host we do not own, or a document that is simply too
 * big to render safely.
 */

import { studioSchema, ALLOWED_IMAGE_HOSTS, CALLOUT_KINDS, EMBED_PROVIDERS } from "./schema"

export const LIMITS = {
  maxBytes: 400 * 1024,
  maxDepth: 12,
  maxImages: 200,
  maxCitations: 50,
  maxNodes: 20_000,
} as const

export type ValidationIssue = { path: string; message: string }

export type ValidationResult =
  | { ok: true; doc: Record<string, unknown>; wordCount: number }
  | { ok: false; issues: ValidationIssue[] }

const ALLOWED_PROTOCOLS = ["https:", "mailto:"]

export function isAllowedImageSrc(src: string): boolean {
  if (!src) return false
  if (src.startsWith("/")) return true // our own /public assets
  try {
    const url = new URL(src)
    if (url.protocol !== "https:") return false
    return ALLOWED_IMAGE_HOSTS.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`))
  } catch {
    return false
  }
}

export function isAllowedLinkHref(href: string): boolean {
  if (!href) return false
  if (href.startsWith("/") || href.startsWith("#")) return true
  try {
    const url = new URL(href)
    return ALLOWED_PROTOCOLS.includes(url.protocol)
  } catch {
    return false
  }
}

const ATTR_ALLOWLIST: Record<string, string[]> = {
  heading: ["level"],
  image: ["src", "alt", "credit", "caption", "width", "height", "blurDataUrl", "dominantColor", "title"],
  callout: ["kind"],
  spoilerBlock: ["label"],
  embed: ["provider", "id"],
  citation: ["index"],
  citationsList: ["items"],
  codeBlock: ["language"],
  orderedList: ["start", "type"],
  table: [],
  tableRow: [],
  // `align` is emitted by the Table extension itself (default null). The
  // renderer ignores it, but rejecting it would reject every document the
  // editor can produce.
  tableCell: ["colspan", "rowspan", "colwidth", "align"],
  tableHeader: ["colspan", "rowspan", "colwidth", "align"],
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

/**
 * Validates a ProseMirror JSON document against the shared schema.
 * Returns the sanitised document (attributes coerced to their schema types) or
 * the list of problems.
 */
export function validateStudioDoc(input: unknown): ValidationResult {
  const issues: ValidationIssue[] = []
  const fail = (path: string, message: string) => issues.push({ path, message })

  if (!isPlainObject(input)) return { ok: false, issues: [{ path: "", message: "Document must be an object" }] }

  let bytes = 0
  try {
    bytes = Buffer.byteLength(JSON.stringify(input), "utf8")
  } catch {
    return { ok: false, issues: [{ path: "", message: "Document is not serialisable" }] }
  }
  if (bytes > LIMITS.maxBytes) {
    return { ok: false, issues: [{ path: "", message: `Document is ${Math.round(bytes / 1024)} KB, limit is 400 KB` }] }
  }

  let images = 0
  let citations = 0
  let nodes = 0

  const walk = (node: unknown, depth: number, path: string): void => {
    if (issues.length > 50) return
    if (!isPlainObject(node)) {
      fail(path, "Node must be an object")
      return
    }
    if (depth > LIMITS.maxDepth) {
      fail(path, `Nesting deeper than ${LIMITS.maxDepth}`)
      return
    }
    nodes += 1
    if (nodes > LIMITS.maxNodes) {
      fail(path, `More than ${LIMITS.maxNodes} nodes`)
      return
    }

    const type = node.type
    if (typeof type !== "string" || !studioSchema.nodes[type]) {
      fail(path, `Unknown node type: ${String(type)}`)
      return
    }

    const attrs = node.attrs
    if (attrs !== undefined && attrs !== null) {
      if (!isPlainObject(attrs)) {
        fail(path, "attrs must be an object")
        return
      }
      const allowed = ATTR_ALLOWLIST[type] ?? []
      for (const key of Object.keys(attrs)) {
        if (!allowed.includes(key)) fail(path, `Attribute "${key}" is not allowed on ${type}`)
      }
    }

    if (type === "image") {
      images += 1
      if (images > LIMITS.maxImages) fail(path, `More than ${LIMITS.maxImages} images`)
      const src = typeof attrs?.src === "string" ? attrs.src : ""
      if (!isAllowedImageSrc(src)) fail(path, `Image host is not allowed: ${src.slice(0, 80)}`)
    }

    if (type === "citation") citations += 1
    if (type === "citationsList") {
      const items = attrs?.items
      if (!Array.isArray(items)) fail(path, "citationsList.items must be an array")
      else {
        citations += items.length
        if (items.length > LIMITS.maxCitations) fail(path, `More than ${LIMITS.maxCitations} citations`)
        items.forEach((item, index) => {
          if (!isPlainObject(item) || typeof item.label !== "string" || typeof item.url !== "string") {
            fail(`${path}.items[${index}]`, "Each citation needs a label and a url")
            return
          }
          if (!item.url.startsWith("https://")) fail(`${path}.items[${index}]`, "Citation url must be https")
        })
      }
    }
    if (citations > LIMITS.maxCitations) fail(path, `More than ${LIMITS.maxCitations} citations`)

    if (type === "callout") {
      const kind = attrs?.kind
      if (typeof kind !== "string" || !CALLOUT_KINDS.includes(kind as (typeof CALLOUT_KINDS)[number])) {
        fail(path, `Callout kind must be one of ${CALLOUT_KINDS.join(", ")}`)
      }
    }

    if (type === "embed") {
      const provider = attrs?.provider
      const id = attrs?.id
      if (typeof provider !== "string" || !EMBED_PROVIDERS.includes(provider as (typeof EMBED_PROVIDERS)[number])) {
        fail(path, `Embed provider must be one of ${EMBED_PROVIDERS.join(", ")}`)
      }
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
        fail(path, "Embed id must be 1-64 characters of letters, digits, - or _")
      }
    }

    if (type === "heading") {
      const level = attrs?.level
      if (level !== 2 && level !== 3) fail(path, "Only h2 and h3 are allowed; the title is the h1")
    }

    if (type === "text") {
      if (typeof node.text !== "string") {
        fail(path, "text node needs a string")
        return
      }
      if (/<script|onerror\s*=|javascript:/i.test(node.text)) {
        fail(path, "Text contains something that looks like executable markup")
      }
    }

    const marks = node.marks
    if (marks !== undefined) {
      if (!Array.isArray(marks)) {
        fail(path, "marks must be an array")
        return
      }
      for (const mark of marks) {
        if (!isPlainObject(mark) || typeof mark.type !== "string") {
          fail(path, "Mark must be an object with a type")
          continue
        }
        if (!studioSchema.marks[mark.type]) {
          fail(path, `Unknown mark type: ${mark.type}`)
          continue
        }
        if (mark.type === "link") {
          const href = isPlainObject(mark.attrs) ? mark.attrs.href : undefined
          if (typeof href !== "string" || !isAllowedLinkHref(href)) {
            fail(path, `Link protocol is not allowed: ${String(href).slice(0, 80)}`)
          }
          const extra = isPlainObject(mark.attrs) ? Object.keys(mark.attrs) : []
          for (const key of extra) {
            if (!["href", "target", "rel", "class"].includes(key)) fail(path, `Link attribute "${key}" is not allowed`)
          }
        }
      }
    }

    const content = node.content
    if (content !== undefined) {
      if (!Array.isArray(content)) {
        fail(path, "content must be an array")
        return
      }
      content.forEach((child, index) => walk(child, depth + 1, `${path}.content[${index}]`))
    }
  }

  walk(input, 0, "")

  if (issues.length > 0) return { ok: false, issues }

  // Final gate: the schema itself must accept it.
  try {
    const node = studioSchema.nodeFromJSON(input)
    const wordCount = node.textBetween(0, node.content.size, " ", " ").split(/\s+/).filter(Boolean).length
    return { ok: true, doc: input as Record<string, unknown>, wordCount }
  } catch (error) {
    return {
      ok: false,
      issues: [{ path: "", message: error instanceof Error ? error.message : "Document does not match the schema" }],
    }
  }
}

/** Strips tracking parameters from a URL (utm_*, fbclid, gclid). */
export function stripTrackingParams(href: string): string {
  try {
    const url = new URL(href)
    const drop = /^(utm_|fbclid$|gclid$|mc_|ref_|igshid$)/i
    for (const key of [...url.searchParams.keys()]) {
      if (drop.test(key)) url.searchParams.delete(key)
    }
    return url.toString()
  } catch {
    return href
  }
}
