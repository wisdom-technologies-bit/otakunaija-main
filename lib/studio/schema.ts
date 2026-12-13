/**
 * The one content schema, shared by the editor and the server.
 *
 * Canonical content is a ProseMirror JSON document. This module is the only
 * place node and mark types are defined; the TipTap editor builds its schema
 * from `studioExtensions`, and the server validates incoming JSON against the
 * same `getSchema()` output, so the two can never drift.
 *
 * Deliberately small: no underline, no raw HTML, no arbitrary embeds, h2/h3
 * only (the article title is the h1), and every node that could carry a URL
 * restricts it to https/mailto.
 */

import { Mark, Node, getSchema, type Extensions } from "@tiptap/core"
import StarterKit from "@tiptap/starter-kit"
import { Table, TableCell, TableHeader, TableRow } from "@tiptap/extension-table"
import Image from "@tiptap/extension-image"
import Link from "@tiptap/extension-link"

export const CALLOUT_KINDS = ["info", "warning", "tip"] as const
export type CalloutKind = (typeof CALLOUT_KINDS)[number]

/** Only these providers may be embedded, and only by id. Never a raw URL. */
export const EMBED_PROVIDERS = ["youtube", "x"] as const
export type EmbedProvider = (typeof EMBED_PROVIDERS)[number]

export type CitationItem = { label: string; url: string }

export const ALLOWED_IMAGE_HOSTS = [
  "res.cloudinary.com",
  "images.otakunaija.name.ng",
  "cdn.otakunaija.name.ng",
] as const

/** A callout: a quote with a label, rendered as its own component. */
const Callout = Node.create({
  name: "callout",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      kind: { default: "info" },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-callout]" }]
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { "data-callout": String(HTMLAttributes.kind ?? "info") }, 0]
  },
})

/** Collapsed content the reader opens on tap. Never raw HTML. */
const SpoilerBlock = Node.create({
  name: "spoilerBlock",
  group: "block",
  content: "block+",
  defining: true,
  addAttributes() {
    return {
      label: { default: "Spoiler" },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-spoiler]" }]
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { "data-spoiler": String(HTMLAttributes.label ?? "Spoiler") }, 0]
  },
})

/** An embed facade: provider + id only, the script loads on click. */
const Embed = Node.create({
  name: "embed",
  group: "block",
  atom: true,
  draggable: true,
  addAttributes() {
    return {
      provider: { default: "youtube" },
      id: { default: "" },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-embed]" }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "div",
      {
        "data-embed": `${String(HTMLAttributes.provider)}:${String(HTMLAttributes.id)}`,
      },
    ]
  },
})

/**
 * An entity mention: `@Name` in the text, stored as an ID.
 *
 * The document never stores a slug or a URL, so renaming an entity updates
 * every article that mentions it. The label is a snapshot of what the writer
 * saw, used for the plain-text fallbacks (RSS, newsletter, search) and for the
 * reader if the entity is temporarily unavailable.
 */
const EntityMention = Node.create({
  name: "entityMention",
  inline: true,
  group: "inline",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      entityId: { default: 0 },
      label: { default: "" },
    }
  },
  parseHTML() {
    return [{ tag: "span[data-entity-mention]" }]
  },
  renderHTML({ HTMLAttributes }) {
    return [
      "span",
      {
        "data-entity-mention": String(HTMLAttributes.entityId ?? ""),
        "data-label": String(HTMLAttributes.label ?? ""),
      },
      String(HTMLAttributes.label ?? ""),
    ]
  },
  renderText({ node }) {
    return String(node.attrs.label ?? "")
  },
})

/**
 * The three Stage 3 layout blocks.
 *
 * Each is an atom holding structured data in `attrs`, never free HTML: the
 * server validates the shape (lib/studio/validate.ts), markdown gets a readable
 * fallback, and the reader renders them from data alone. Facts that belong to
 * an entity page live in the entity's own `facts` column, not here.
 */
const Infobox = Node.create({
  name: "infobox",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      title: { default: "" },
      entityId: { default: 0 },
      rows: { default: [] },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-infobox]" }]
  },
  renderHTML({ HTMLAttributes }) {
    return ["div", { "data-infobox": String(HTMLAttributes.title ?? "") }]
  },
})

const Timeline = Node.create({
  name: "timeline",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      title: { default: "" },
      items: { default: [] },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-timeline]" }]
  },
  renderHTML() {
    return ["div", { "data-timeline": "" }]
  },
})

const Comparison = Node.create({
  name: "comparison",
  group: "block",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      title: { default: "" },
      columns: { default: [] },
      rows: { default: [] },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-comparison]" }]
  },
  renderHTML() {
    return ["div", { "data-comparison": "" }]
  },
})

/**
 * The BEFORE/AFTER comparison slider (prompt 54 Part 2.4).
 *
 * Two pictures from the media library and two labels ("TV" / "Blu-ray"). The
 * data is boring on purpose: the reader renders the slider from attributes
 * alone, the server validates both alts and both credits, and markdown gets a
 * readable two-image fallback. No raw HTML, no arbitrary URL: the same image
 * host allowlist the image block uses applies to both frames.
 */
const ImageCompare = Node.create({
  name: "imageCompare",
  group: "block",
  atom: true,
  selectable: true,
  draggable: true,
  addAttributes() {
    return {
      title: { default: "" },
      beforeSrc: { default: "" },
      beforeAlt: { default: "" },
      beforeCredit: { default: "" },
      beforeLabel: { default: "Before" },
      afterSrc: { default: "" },
      afterAlt: { default: "" },
      afterCredit: { default: "" },
      afterLabel: { default: "After" },
      width: { default: null },
      height: { default: null },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-image-compare]" }]
  },
  renderHTML() {
    return ["div", { "data-image-compare": "" }]
  },
})

/**
 * RUBY annotations (prompt 54 Part 2.4).
 *
 * A mark, not a node, because the reading belongs to a run of text: the base
 * text is the marked text and `reading` is what goes in <rt>. Rendered with
 * <rp> as well so a browser without ruby support still shows
 * "base (reading)" instead of the reading glued to the word.
 */
const Ruby = Mark.create({
  name: "ruby",
  inclusive: false,
  addAttributes() {
    return {
      reading: { default: "" },
    }
  },
  parseHTML() {
    return [{ tag: "ruby" }]
  },
  renderHTML({ HTMLAttributes }) {
    const reading = String(HTMLAttributes.reading ?? "")
    return ["ruby", {}, 0, ["rp", {}, "("], ["rt", {}, reading], ["rp", {}, ")"]]
  },
})

/** Inline marker `[^1]` pointing at the citations list. */
const Citation = Node.create({
  name: "citation",
  inline: true,
  group: "inline",
  atom: true,
  selectable: true,
  addAttributes() {
    return {
      index: { default: 1 },
    }
  },
  parseHTML() {
    return [{ tag: "sup[data-citation]" }]
  },
  renderHTML({ HTMLAttributes }) {
    return ["sup", { "data-citation": String(HTMLAttributes.index ?? 1) }, `[${HTMLAttributes.index ?? 1}]`]
  },
})

/** The citations list at the end of the document. */
const CitationsList = Node.create({
  name: "citationsList",
  group: "block",
  atom: true,
  addAttributes() {
    return {
      items: { default: [] },
    }
  },
  parseHTML() {
    return [{ tag: "div[data-citations]" }]
  },
  renderHTML() {
    return ["div", { "data-citations": "" }]
  },
})

/**
 * The table, with one extra attribute: `sortable` (prompt 54 Part 2.4).
 *
 * The attribute lives on the table node, so a document says "this table can be
 * sorted by clicking a header". The reader renders a plain, scrollable table on
 * the server and the island only adds the header buttons on top, so a browser
 * without JavaScript still gets the whole table.
 */
const StudioTable = Table.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      sortable: {
        default: false,
        parseHTML: (element: HTMLElement) => element.getAttribute("data-sortable") === "true",
        renderHTML: (attributes: Record<string, unknown>) =>
          attributes.sortable === true ? { "data-sortable": "true" } : {},
      },
    }
  },
})

const StudioImage = Image.extend({
  addAttributes() {
    return {
      ...this.parent?.(),
      alt: { default: "" },
      credit: { default: "" },
      caption: { default: "" },
      width: { default: null },
      height: { default: null },
      blurDataUrl: { default: null },
      dominantColor: { default: null },
      // Prompt 54 Part 2.3: "float right, 220-260px" on desktop, full width on
      // mobile. Stored as a word, never as a pixel value, so the reader decides
      // the width and print can ignore it.
      float: { default: null },
    }
  },
})

export const studioExtensions: Extensions = [
  StarterKit.configure({
    // The article title is the h1; the body starts at h2.
    heading: { levels: [2, 3] },
    // Not in the content model on purpose.
    underline: false,
    link: false,
    codeBlock: { HTMLAttributes: { spellcheck: "false" } },
  }),
  Link.configure({
    openOnClick: false,
    autolink: false,
    protocols: ["https", "mailto"],
    HTMLAttributes: { rel: "nofollow ugc noopener", target: "_blank" },
  }),
  StudioTable.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  StudioImage.configure({ inline: false, allowBase64: false }),
  Callout,
  SpoilerBlock,
  Embed,
  Citation,
  CitationsList,
  EntityMention,
  Infobox,
  Timeline,
  Comparison,
  ImageCompare,
  Ruby,
]

/** The ProseMirror schema. Identical on the client and on the server. */
export const studioSchema = getSchema(studioExtensions)

export type StudioDoc = Record<string, unknown>

/** A blank document: one empty paragraph. */
export function emptyDoc(): StudioDoc {
  return { type: "doc", content: [{ type: "paragraph" }] }
}
