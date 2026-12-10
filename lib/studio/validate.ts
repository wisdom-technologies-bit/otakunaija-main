/**
 * Server-side validation for every studio write.
 *
 * The client is never trusted. Each rule here is a hard failure that rejects the
 * write: an unknown node or mark, an attribute we do not define, a javascript:
 * link, an image from a host we do not own, or a document that is simply too
 * big to render safely.
 *
 * Two things changed in Prompt 52, both because a real writer hit them:
 *
 *  - The document is NORMALISED first (lib/studio/normalize.ts). TipTap's link
 *    mark emits `title: null`; the old allowlist rejected it, so a pasted link
 *    made the whole article unsubmittable. Normalisation drops null/empty and
 *    default-valued attributes before the allowlist sees them, and `title` is
 *    now a first-class optional attribute on links.
 *  - A rejection is reported in words a writer understands ("Paragraph 12: a
 *    link has an unsupported setting") with the top-level block index, so the
 *    editor can scroll to and highlight the node instead of printing a JSON path.
 */

import { studioSchema, ALLOWED_IMAGE_HOSTS, CALLOUT_KINDS, EMBED_PROVIDERS } from "./schema"
import { normalizeDoc } from "./normalize"

export const LIMITS = {
  maxBytes: 400 * 1024,
  maxDepth: 12,
  maxImages: 200,
  maxCitations: 50,
  maxNodes: 20_000,
} as const

export type ValidationIssue = {
  /** Machine path, kept for logs. Never shown to a writer. */
  path: string
  /** Human sentence, shown to a writer. */
  message: string
  /** Top-level block index, for the editor's locate action. */
  locate?: number
  code?: string
}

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
  if (/[\u0000-\u001f\u007f]/.test(href)) return false
  if (href.startsWith("/") || href.startsWith("#")) return true
  try {
    const url = new URL(href)
    return ALLOWED_PROTOCOLS.includes(url.protocol)
  } catch {
    return false
  }
}

/** A link title is optional text: control characters out, whitespace collapsed. */
export function sanitizeLinkTitle(value: string): string {
  return value
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 200)
}

const ATTR_ALLOWLIST: Record<string, string[]> = {
  heading: ["level"],
  image: [
    "src",
    "alt",
    "credit",
    "caption",
    "width",
    "height",
    "blurDataUrl",
    "dominantColor",
    "title",
    "assetId",
    "focalX",
    "focalY",
  ],
  callout: ["kind"],
  spoilerBlock: ["label"],
  embed: ["provider", "id"],
  citation: ["index"],
  citationsList: ["items"],
  entityMention: ["entityId", "label"],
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

/** Attributes a link mark may carry. `title` is TipTap's own, often null. */
export const LINK_ATTRS = ["href", "target", "rel", "class", "title"] as const

const NODE_LABELS: Record<string, string> = {
  paragraph: "Paragraph",
  heading: "Heading",
  image: "Image",
  callout: "Callout",
  spoilerBlock: "Spoiler",
  embed: "Embed",
  citation: "Citation",
  citationsList: "Sources list",
  entityMention: "Mention",
  codeBlock: "Code block",
  bulletList: "Bullet list",
  orderedList: "Numbered list",
  listItem: "List item",
  blockquote: "Quote",
  table: "Table",
  tableRow: "Table row",
  tableCell: "Table cell",
  tableHeader: "Table header",
  horizontalRule: "Divider",
  text: "Text",
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

type BlockInfo = { index: number; label: string; ordinal: number }

/**
 * Validates a ProseMirror JSON document against the shared schema.
 * Returns the normalised, sanitised document or the list of problems.
 */
export function validateStudioDoc(input: unknown): ValidationResult {
  if (!isPlainObject(input)) {
    return { ok: false, issues: [{ path: "", message: "The document could not be read.", code: "not_an_object" }] }
  }

  // Normalise first: null/empty/default-valued attributes are not problems.
  const normalised = normalizeDoc(input) as Record<string, unknown>

  const issues: ValidationIssue[] = []
  let currentBlock: BlockInfo | null = null
  let blockCounter = -1
  const ordinalByType = new Map<string, number>()

  const fail = (message: string, code: string, path: string, block: BlockInfo | null = currentBlock) => {
    issues.push({ path, message, code, ...(block ? { locate: block.index } : {}) })
  }

  let bytes = 0
  try {
    bytes = Buffer.byteLength(JSON.stringify(normalised), "utf8")
  } catch {
    return { ok: false, issues: [{ path: "", message: "The document could not be read.", code: "not_serialisable" }] }
  }
  if (bytes > LIMITS.maxBytes) {
    return {
      ok: false,
      issues: [
        {
          path: "",
          message: `This article is ${Math.round(bytes / 1024)} KB, which is over the ${Math.round(LIMITS.maxBytes / 1024)} KB limit. Split it into two articles.`,
          code: "too_big",
        },
      ],
    }
  }

  let images = 0
  let citations = 0
  let nodes = 0

  const walk = (node: unknown, depth: number, path: string, block: BlockInfo | null): void => {
    if (issues.length > 50) return
    if (!isPlainObject(node)) {
      fail("Part of the article could not be read.", "bad_node", path, block)
      return
    }
    if (depth > LIMITS.maxDepth) {
      fail("The article is nested too deeply to save.", "too_deep", path, block)
      return
    }
    nodes += 1
    if (nodes > LIMITS.maxNodes) {
      fail("The article has too many parts to save. Split it up.", "too_many_nodes", path, block)
      return
    }

    const type = node.type
    if (typeof type !== "string" || !studioSchema.nodes[type]) {
      fail(`There is a "${String(type)}" block that this editor does not support.`, "unknown_node", path, block)
      return
    }

    // A top-level block is what the editor can scroll to.
    let here = block
    if (depth === 1) {
      const ordinal = (ordinalByType.get(type) ?? 0) + 1
      ordinalByType.set(type, ordinal)
      blockCounter += 1
      here = { index: blockCounter, label: NODE_LABELS[type] ?? "Block", ordinal }
    }

    const label = here ? `${here.label} ${here.ordinal}` : "The article"

    const attrs = node.attrs
    if (attrs !== undefined && attrs !== null) {
      if (!isPlainObject(attrs)) {
        fail(`${label} has settings that could not be read.`, "bad_attrs", path, here)
        return
      }
      const allowed = ATTR_ALLOWLIST[type] ?? []
      for (const key of Object.keys(attrs)) {
        if (!allowed.includes(key)) {
          fail(`${label} has an unsupported setting "${key}".`, "unknown_attribute", path, here)
        }
      }
    }

    if (type === "image") {
      images += 1
      if (images > LIMITS.maxImages) fail("There are too many images in this article.", "too_many_images", path, here)
      const src = typeof attrs?.src === "string" ? attrs.src : ""
      if (!isAllowedImageSrc(src)) {
        fail(
          `${label} is not hosted on OtakuNaija. Upload it in the editor instead of pasting a link.`,
          "image_host",
          path,
          here,
        )
      }
    }

    if (type === "entityMention") {
      const entityId = attrs?.entityId
      const label = attrs?.label
      // The ID must be a positive integer, never a string, never a URL. A
      // document that fails here is rejected rather than quietly rendered as
      // text, because a mention pointing at nothing is worse than no mention.
      if (typeof entityId !== "number" || !Number.isInteger(entityId) || entityId <= 0) {
        fail(`${label} points at an entity that does not exist.`, "mention_id", path, here)
      }
      if (typeof label !== "string" || label.trim().length === 0 || label.length > 120) {
        fail("A mention has no readable name.", "mention_label", path, here)
      }
    }

    if (type === "citation") citations += 1
    if (type === "citationsList") {
      const items = attrs?.items
      if (!Array.isArray(items)) {
        fail("The sources list could not be read.", "bad_citations", path, here)
      } else {
        citations += items.length
        if (items.length > LIMITS.maxCitations) {
          fail("There are too many sources in the list.", "too_many_citations", path, here)
        }
        items.forEach((item, index) => {
          if (!isPlainObject(item) || typeof item.label !== "string" || typeof item.url !== "string") {
            fail(`Source ${index + 1} needs a label and a link.`, "bad_citation", `${path}.items[${index}]`, here)
            return
          }
          if (!item.url.startsWith("https://")) {
            fail(`Source ${index + 1} must be an https link.`, "citation_protocol", `${path}.items[${index}]`, here)
          }
        })
      }
    }
    if (citations > LIMITS.maxCitations) {
      fail("There are too many citations in this article.", "too_many_citations", path, here)
    }

    if (type === "callout") {
      // Normalisation drops a value equal to its schema default, so the check
      // applies the default itself instead of reading a missing attribute as bad.
      const kind = typeof attrs?.kind === "string" ? attrs.kind : "info"
      if (!CALLOUT_KINDS.includes(kind as (typeof CALLOUT_KINDS)[number])) {
        fail(`${label} must be info, warning or tip.`, "callout_kind", path, here)
      }
    }

    if (type === "embed") {
      const provider = typeof attrs?.provider === "string" ? attrs.provider : "youtube"
      const id = attrs?.id
      if (!EMBED_PROVIDERS.includes(provider as (typeof EMBED_PROVIDERS)[number])) {
        fail(`${label} uses a provider we do not embed.`, "embed_provider", path, here)
      }
      if (typeof id !== "string" || !/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
        fail(`${label} needs a valid video or post id.`, "embed_id", path, here)
      }
    }

    if (type === "heading") {
      const level = attrs?.level
      if (level !== 2 && level !== 3) {
        fail(`${label} must be a subheading (h2 or h3). The article title is the heading.`, "heading_level", path, here)
      }
    }

    if (type === "text") {
      if (typeof node.text !== "string") {
        fail(`${label} has no readable text.`, "bad_text", path, here)
        return
      }
      if (/<script|onerror\s*=|javascript:/i.test(node.text)) {
        fail(`${label} contains something that looks like code.`, "script_text", path, here)
      }
    }

    const marks = node.marks
    if (marks !== undefined) {
      if (!Array.isArray(marks)) {
        fail(`${label} has formatting that could not be read.`, "bad_marks", path, here)
        return
      }
      for (const mark of marks) {
        if (!isPlainObject(mark) || typeof mark.type !== "string") {
          fail(`${label} has formatting that could not be read.`, "bad_mark", path, here)
          continue
        }
        if (!studioSchema.marks[mark.type]) {
          fail(`${label} uses a kind of formatting this editor does not support.`, "unknown_mark", path, here)
          continue
        }
        if (mark.type === "link") {
          const markAttrs = isPlainObject(mark.attrs) ? mark.attrs : {}
          const href = markAttrs.href
          if (typeof href !== "string" || !isAllowedLinkHref(href)) {
            fail(`${label}: a link points somewhere we do not allow. Use an https:// or mailto: link.`, "link_protocol", path, here)
          }
          for (const key of Object.keys(markAttrs)) {
            if (!(LINK_ATTRS as readonly string[]).includes(key)) {
              fail(`${label}: a link has an unsupported setting "${key}".`, "link_attribute", path, here)
              continue
            }
            if (key === "title") {
              const title = markAttrs.title
              if (typeof title !== "string") {
                fail(`${label}: a link's title must be text.`, "link_title_type", path, here)
              } else if (title.length > 200) {
                fail(`${label}: a link's title is longer than 200 characters.`, "link_title_length", path, here)
              }
            }
          }
        }
      }
    }

    const content = node.content
    if (content !== undefined) {
      if (!Array.isArray(content)) {
        fail(`${label} could not be read.`, "bad_content", path, here)
        return
      }
      content.forEach((child, index) => walk(child, depth + 1, `${path}.content[${index}]`, here))
    }
  }

  walk(normalised, 0, "", null)

  if (issues.length > 0) return { ok: false, issues }

  // Final gate: the schema itself must accept it.
  try {
    const node = studioSchema.nodeFromJSON(normalised)
    const wordCount = node.textBetween(0, node.content.size, " ", " ").split(/\s+/).filter(Boolean).length
    return { ok: true, doc: normalised, wordCount }
  } catch (error) {
    return {
      ok: false,
      issues: [
        {
          path: "",
          message: `The article could not be read: ${error instanceof Error ? error.message : "unknown problem"}.`,
          code: "schema",
        },
      ],
    }
  }
}

/** The first problem, phrased for a writer, and where to find it. */
export function firstIssue(result: Extract<ValidationResult, { ok: false }>): { message: string; locate?: number } {
  const issue = result.issues[0]
  return { message: issue?.message ?? "The article could not be saved.", ...(issue?.locate !== undefined ? { locate: issue.locate } : {}) }
}

/** Strips tracking parameters from a URL (utm_*, fbclid, gclid, mc_*). */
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
