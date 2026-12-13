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
    "float",
  ],
  callout: ["kind"],
  spoilerBlock: ["label"],
  embed: ["provider", "id"],
  citation: ["index"],
  citationsList: ["items"],
  entityMention: ["entityId", "label"],
  infobox: ["title", "entityId", "rows"],
  timeline: ["title", "items"],
  comparison: ["title", "columns", "rows"],
  imageCompare: [
    "title",
    "beforeSrc",
    "beforeAlt",
    "beforeCredit",
    "beforeLabel",
    "afterSrc",
    "afterAlt",
    "afterCredit",
    "afterLabel",
    "width",
    "height",
  ],
  codeBlock: ["language"],
  orderedList: ["start", "type"],
  table: ["sortable"],
  tableRow: [],
  // `align` is emitted by the Table extension itself (default null). The
  // renderer ignores it, but rejecting it would reject every document the
  // editor can produce.
  tableCell: ["colspan", "rowspan", "colwidth", "align"],
  tableHeader: ["colspan", "rowspan", "colwidth", "align"],
}

/** Attributes a link mark may carry. `title` is TipTap's own, often null. */
export const LINK_ATTRS = ["href", "target", "rel", "class", "title"] as const

/** Attributes a mark may carry, by mark name. Anything else is rejected. */
export const MARK_ATTR_ALLOWLIST: Record<string, string[]> = {
  link: [...LINK_ATTRS],
  // Prompt 54 Part 2.4: the reading that goes in <rt>. Text only.
  ruby: ["reading"],
}

const NODE_LABELS: Record<string, string> = {
  paragraph: "Paragraph",
  heading: "Heading",
  image: "Image",
  callout: "Callout",
  spoilerBlock: "Spoiler",
  embed: "Embed",
  citation: "Citation",
  citationsList: "Sources list",
  infobox: "Fact box",
  timeline: "Timeline",
  comparison: "Comparison table",
  imageCompare: "Before/after slider",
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
      const float = attrs?.float
      if (float !== undefined && float !== "right") {
        fail(`${label}: an image can float right or not at all.`, "image_float", path, here)
      }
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

    if (type === "imageCompare") {
      // Part 2.4. Both frames need a picture, both need alt text and both need a
      // credit: a comparison of two copyrighted frames without attribution is
      // exactly what this block would be used for.
      const frames = [
        { src: attrs?.beforeSrc, alt: attrs?.beforeAlt, credit: attrs?.beforeCredit, side: "before" },
        { src: attrs?.afterSrc, alt: attrs?.afterAlt, credit: attrs?.afterCredit, side: "after" },
      ]
      for (const frame of frames) {
        const src = typeof frame.src === "string" ? frame.src : ""
        if (!isAllowedImageSrc(src)) {
          fail(
            `The ${frame.side} picture is not hosted on OtakuNaija. Pick it from the media library.`,
            "image_compare_host",
            path,
            here,
          )
        }
        const alt = typeof frame.alt === "string" ? frame.alt.trim() : ""
        if (alt.length === 0 || alt.length > 200) {
          fail(`The ${frame.side} picture needs alt text (up to 200 characters).`, "image_compare_alt", path, here)
        }
        const credit = typeof frame.credit === "string" ? frame.credit.trim() : ""
        if (credit.length === 0 || credit.length > 200) {
          fail(`The ${frame.side} picture needs a credit (up to 200 characters).`, "image_compare_credit", path, here)
        }
      }
      const title = typeof attrs?.title === "string" ? attrs.title : ""
      if (title.length > 80) fail(`${label} needs a shorter title.`, "image_compare_title", path, here)
      for (const key of ["beforeLabel", "afterLabel"] as const) {
        const value = attrs?.[key]
        if (value !== undefined && (typeof value !== "string" || value.length > 24)) {
          fail(`${label} has a label that is too long.`, "image_compare_label", path, here)
        }
      }
    }

    if (type === "table") {
      const sortable = attrs?.sortable
      if (sortable !== undefined && typeof sortable !== "boolean") {
        fail(`${label} has a sortable setting that could not be read.`, "table_sortable", path, here)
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

    if (type === "infobox") {
      const rows = attrs?.rows
      if (!Array.isArray(rows)) {
        fail(`${label} could not be read.`, "bad_infobox", path, here)
      } else if (rows.length > 12) {
        fail(`${label} has too many rows. Keep it to 12.`, "infobox_rows", path, here)
      } else {
        for (const row of rows) {
          if (!isPlainObject(row) || typeof row.label !== "string" || typeof row.value !== "string") {
            fail(`${label} has a row that is not a label and a value.`, "bad_infobox_row", path, here)
            break
          }
          if (row.label.length > 60 || row.value.length > 200) {
            fail(`${label} has a row that is too long.`, "infobox_row_long", path, here)
            break
          }
        }
      }
      const title = attrs?.title
      if (title !== undefined && (typeof title !== "string" || title.length > 80)) {
        fail(`${label} needs a shorter title.`, "infobox_title", path, here)
      }
    }

    if (type === "timeline") {
      const items = attrs?.items
      if (!Array.isArray(items)) {
        fail(`${label} could not be read.`, "bad_timeline", path, here)
      } else if (items.length > 20) {
        fail(`${label} has too many entries. Keep it to 20.`, "timeline_items", path, here)
      } else {
        for (const item of items) {
          if (!isPlainObject(item) || typeof item.date !== "string" || typeof item.label !== "string") {
            fail(`${label} has an entry without a date and a label.`, "bad_timeline_item", path, here)
            break
          }
          if (item.date.length > 40 || item.label.length > 120) {
            fail(`${label} has an entry that is too long.`, "timeline_item_long", path, here)
            break
          }
          const detail = item.detail
          if (detail !== undefined && (typeof detail !== "string" || detail.length > 200)) {
            fail(`${label} has an entry with too much detail.`, "timeline_detail", path, here)
            break
          }
        }
      }
    }

    if (type === "comparison") {
      const columns = attrs?.columns
      const rows = attrs?.rows
      if (!Array.isArray(columns) || !Array.isArray(rows)) {
        fail(`${label} could not be read.`, "bad_comparison", path, here)
      } else if (columns.length < 2 || columns.length > 4) {
        fail(`${label} needs two to four columns.`, "comparison_columns", path, here)
      } else if (rows.length > 12) {
        fail(`${label} has too many rows. Keep it to 12.`, "comparison_rows", path, here)
      } else {
        for (const column of columns) {
          if (typeof column !== "string" || column.length > 40) {
            fail(`${label} has a column name that is too long.`, "comparison_column", path, here)
            break
          }
        }
        for (const row of rows) {
          if (!isPlainObject(row) || typeof row.label !== "string" || !Array.isArray(row.values)) {
            fail(`${label} has a row that is not a label and a set of values.`, "bad_comparison_row", path, here)
            break
          }
          if (row.values.length !== columns.length || row.values.some((value) => typeof value !== "string" || value.length > 120)) {
            fail(`${label} has a row that does not line up with the columns.`, "comparison_row", path, here)
            break
          }
        }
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
        const markAllowed = MARK_ATTR_ALLOWLIST[mark.type]
        if (markAllowed) {
          const markAttrs = isPlainObject(mark.attrs) ? mark.attrs : {}
          for (const key of Object.keys(markAttrs)) {
            if (!markAllowed.includes(key)) {
              fail(`${label}: "${mark.type}" has an unsupported setting "${key}".`, "mark_attribute", path, here)
            }
          }
        }
        if (mark.type === "ruby") {
          const reading = isPlainObject(mark.attrs) ? mark.attrs.reading : undefined
          if (typeof reading !== "string" || reading.trim().length === 0 || reading.length > 60) {
            fail(`${label}: a reading needs the characters that go above the text (up to 60).`, "ruby_reading", path, here)
          }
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
