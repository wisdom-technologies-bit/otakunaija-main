/**
 * Contributor markdown: sanitised at publish time AND at render time.
 *
 * Two layers, on purpose:
 *
 *  1. Publish time — `sanitizeContributorMarkdown()` runs when a submission is
 *     saved for publishing. It removes raw HTML, unsafe URLs and hotlinked
 *     images, so the text stored in `posts.content` is already clean.
 *
 *  2. Render time — `ContributorMarkdown` renders with raw HTML DISABLED (no
 *     rehype-raw) plus `rehype-sanitize` with an explicit allow-list and a host
 *     check on images. Even if a row was written by an older build, or edited
 *     directly in SQL, it cannot inject script.
 *
 * The public blog keeps its existing pipeline for posts without a
 * `contributor_id`; only contributor-origin posts use this one.
 */

import { defaultSchema } from "rehype-sanitize"

// ---------------------------------------------------------------------------
// URL and entity helpers
// ---------------------------------------------------------------------------

/** Decodes the entities that can hide a protocol ("&#106;avascript:"). */
export function decodeHtmlEntities(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);?/gi, (_match, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ""
    })
    .replace(/&#(\d+);?/g, (_match, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : ""
    })
    .replace(/&colon;/gi, ":")
    .replace(/&sol;/gi, "/")
    .replace(/&NewLine;/gi, "")
    .replace(/&Tab;/gi, "")
    .replace(/&amp;/gi, "&")
}

const SAFE_PROTOCOLS = ["http:", "https:", "mailto:"]

/** True for https/mailto and site-relative paths; false for javascript:/data:. */
export function isSafeHref(rawHref: string): boolean {
  const href = decodeHtmlEntities(rawHref).trim()
  if (!href) return false
  // Control characters and whitespace inside the scheme are a classic bypass.
  const compact = href.replace(/[\u0000-\u0020\u007f-\u009f]/g, "")
  if (/^(javascript|data|vbscript|file|blob):/i.test(compact)) return false
  if (compact.startsWith("//")) return false
  if (compact.startsWith("/")) return true
  if (compact.startsWith("#")) return true
  try {
    const url = new URL(compact)
    return SAFE_PROTOCOLS.includes(url.protocol)
  } catch {
    return false
  }
}

/** True when a link points outside our site. */
export function isExternalHref(rawHref: string, siteHost = "otakunaija.name.ng"): boolean {
  const href = decodeHtmlEntities(rawHref).trim()
  if (href.startsWith("/") || href.startsWith("#")) return false
  try {
    const url = new URL(href)
    const host = url.hostname.toLowerCase().replace(/^www\./, "")
    return host !== siteHost.replace(/^www\./, "")
  } catch {
    return false
  }
}

// ---------------------------------------------------------------------------
// Raw HTML removal (publish time)
// ---------------------------------------------------------------------------

/**
 * Removes raw HTML from contributor markdown.
 *
 * `<script>` and `<style>` lose their content too (removing only the tags would
 * leave the payload as visible text or, worse, as a live `<` sequence). Every
 * other tag is removed but its inner text is kept, because people legitimately
 * write `<b>` by accident.
 *
 * Markdown autolinks (`<https://example.com>`, `<mailto:a@b.c>`) are NOT HTML
 * and are preserved.
 */
export function stripRawHtml(markdown: string): string {
  let out = markdown
  // Comments first: they can hide markup from the tag matcher.
  out = out.replace(/<!--[\s\S]*?-->/g, "")
  // Elements whose content must go with the tag.
  out = out.replace(/<(script|style|iframe|object|embed|noscript|template|svg|math)\b[\s\S]*?<\/\1\s*>/gi, "")
  // Unclosed dangerous opening tags.
  out = out.replace(/<\/?(script|style|iframe|object|embed|noscript|template|svg|math)\b[^>]*>/gi, "")
  // Remaining tags, except markdown autolinks.
  out = out.replace(/<(\/?)([a-zA-Z][^>]*)>/g, (match, slash: string, rest: string) => {
    if (!slash && /^(https?:\/\/|mailto:)/i.test(rest)) return match
    return ""
  })
  return out
}

// ---------------------------------------------------------------------------
// Markdown scanning (checklist + submit validation)
// ---------------------------------------------------------------------------

export type MarkdownLink = { text: string; href: string; isImage: boolean }

/** Every link and image in the markdown, in document order. */
export function extractMarkdownLinks(markdown: string): MarkdownLink[] {
  const links: MarkdownLink[] = []
  const imageRe = /!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
  let match: RegExpExecArray | null
  while ((match = imageRe.exec(markdown)) !== null) {
    links.push({ text: match[1] ?? "", href: match[2] ?? "", isImage: true })
  }
  const withoutImages = markdown.replace(imageRe, " ")
  const linkRe = /\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
  while ((match = linkRe.exec(withoutImages)) !== null) {
    links.push({ text: match[1] ?? "", href: match[2] ?? "", isImage: false })
  }
  // Bare autolinks.
  const autoRe = /<((?:https?:\/\/|mailto:)[^>\s]+)>/g
  while ((match = autoRe.exec(withoutImages)) !== null) {
    links.push({ text: match[1] ?? "", href: match[1] ?? "", isImage: false })
  }
  return links
}

export type MarkdownScan = {
  unsafeLinks: string[]
  hotlinkedImages: string[]
  externalLinks: string[]
  hasRawHtml: boolean
}

/** Hosts images may come from. Passed in explicitly so the client bundle does
 *  not depend on server-only env vars (R2_PUBLIC_URL is not public). */
export const DEFAULT_IMAGE_HOSTS = ["res.cloudinary.com"]

export function scanContributorMarkdown(
  markdown: string,
  options: { siteHost?: string; imageHosts?: string[] } = {},
): MarkdownScan {
  const links = extractMarkdownLinks(markdown)
  const hosts = options.imageHosts ?? DEFAULT_IMAGE_HOSTS
  const unsafeLinks: string[] = []
  const hotlinkedImages: string[] = []
  const externalLinks: string[] = []

  for (const link of links) {
    if (!isSafeHref(link.href)) {
      unsafeLinks.push(link.href)
      continue
    }
    if (link.isImage) {
      let host: string | null = null
      try {
        host = new URL(decodeHtmlEntities(link.href)).hostname.toLowerCase()
      } catch {
        host = null
      }
      if (!host || !hosts.includes(host)) hotlinkedImages.push(link.href)
      continue
    }
    if (isExternalHref(link.href, options.siteHost)) externalLinks.push(link.href)
  }

  return {
    unsafeLinks,
    hotlinkedImages,
    externalLinks,
    hasRawHtml: stripRawHtml(markdown) !== markdown,
  }
}

/**
 * The publish-time sanitiser. Raw HTML goes, unsafe links lose their target
 * (the text stays), and hotlinked images are removed entirely (an image with no
 * source is noise).
 */
export function sanitizeContributorMarkdown(
  markdown: string,
  imageHosts: string[] = DEFAULT_IMAGE_HOSTS,
): string {
  let out = stripRawHtml(markdown)

  // Images: drop any whose host is not ours.
  out = out.replace(/!\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (match, alt: string, href: string) => {
    let host: string | null = null
    try {
      host = new URL(decodeHtmlEntities(href)).hostname.toLowerCase()
    } catch {
      host = null
    }
    if (!host || !imageHosts.includes(host)) return ""
    return match
  })

  // Links with an unsafe target: keep the words, drop the link.
  out = out.replace(/\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g, (match, text: string, href: string) => {
    if (isSafeHref(href)) return match
    return text
  })

  // Bare unsafe autolinks (rare, but cheap to cover).
  out = out.replace(/<(?!https?:\/\/|mailto:)([^>\s]+)>/g, "$1")

  return out.replace(/\n{4,}/g, "\n\n\n").trim()
}

// ---------------------------------------------------------------------------
// Render-time allow-list
// ---------------------------------------------------------------------------

/**
 * rehype-sanitize schema for contributor content.
 *
 * Starts from the library's default (which already excludes script, iframe,
 * style, svg, form elements and event handlers) and tightens the two things
 * that matter: link protocols and image sources.
 */
// The schema shape is the library's own; typing it locally keeps the build from
// depending on a transitive type package.
type SanitizeSchema = typeof defaultSchema
export const contributorSanitizeSchema: SanitizeSchema = {
  ...defaultSchema,
  protocols: {
    ...defaultSchema.protocols,
    href: ["http", "https", "mailto"],
    src: ["https"],
  },
  attributes: {
    ...defaultSchema.attributes,
    a: [...(defaultSchema.attributes?.a ?? []), "href", "title"],
    img: ["src", "alt", "title"],
    code: [...(defaultSchema.attributes?.code ?? []), ["className", /^language-./]],
  },
  // Anything not listed here is stripped, including raw HTML elements that
  // somehow survived publish-time cleaning.
  strip: [...(defaultSchema.strip ?? []), "script", "style", "iframe", "object", "embed", "form", "input", "svg"],
}
