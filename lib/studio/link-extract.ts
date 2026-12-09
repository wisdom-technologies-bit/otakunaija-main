/**
 * Pulling the external links out of a document.
 *
 * Pure and client-safe: the editor's Checks tab uses this to count and name the
 * links before asking the server to check them, so it must not drag the
 * fetcher (node:dns, undici) into the browser bundle. The fetching itself is
 * lib/studio/link-check.ts, which re-exports these so existing imports keep
 * working.
 */

export type LinkRef = { href: string; index: number }

export type JsonNode = {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  text?: string
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
}

export function isCheckable(href: string): boolean {
  if (!href) return false
  const trimmed = href.trim()
  if (!/^https?:\/\//i.test(trimmed)) return false
  // Our own pages cannot rot in the same way, and checking them would hammer
  // the site from its own cron.
  try {
    const host = new URL(trimmed).hostname.toLowerCase()
    if (host === "otakunaija.name.ng" || host.endsWith(".otakunaija.name.ng")) return false
  } catch {
    return false
  }
  return true
}

function walk(node: JsonNode, index: number, out: LinkRef[]): void {
  if (node.type === "text") {
    for (const mark of node.marks ?? []) {
      if (mark.type !== "link") continue
      const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : ""
      if (isCheckable(href)) out.push({ href: href.trim(), index })
    }
  }
  for (const child of node.content ?? []) walk(child, index + 1, out)
}

/** Every distinct external link in the document, in reading order. */
export function collectExternalLinks(doc: JsonNode): LinkRef[] {
  const found: LinkRef[] = []
  walk(doc, 0, found)
  const seen = new Set<string>()
  return found.filter((link) => {
    if (seen.has(link.href)) return false
    seen.add(link.href)
    return true
  })
}
