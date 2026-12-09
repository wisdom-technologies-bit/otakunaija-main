/**
 * What happens when a writer pastes into the article.
 *
 * Three things arrive through the clipboard and each needs a different answer:
 *
 *   - a bare image URL: hotlinking breaks later, so it is imported and stored
 *     as a real asset (the image dialog opens with it ready, because alt text
 *     and credit are still required before it can be inserted)
 *   - a bare URL with text selected: the selection becomes the link, which is
 *     what the writer meant
 *   - HTML from Word or Google Docs: the tags come with `style`, `class`,
 *     `mso-*` and font spans; left alone they fight the article stylesheet, so
 *     the markup is reduced to the tags the schema understands
 */

const IMAGE_PATH = /\.(?:jpe?g|png|webp|gif|avif)$/i
const BARE_URL = /^https?:\/\/\S+$/i
const IMAGE_HOST = /^https?:\/\/(?:i\.imgur\.com|images\.unsplash\.com|res\.cloudinary\.com|pbs\.twimg\.com|media\.giphy\.com)\//i

export type PastePlan =
  | { kind: "import-image"; url: string }
  | { kind: "link-selection"; url: string }
  | { kind: "text"; text: string }

/**
 * True when the URL points at an image file. The extension is read from the
 * PATH, not the whole string, so `/page?img=hero.jpg` stays a page.
 */
export function looksLikeImageUrl(url: string): boolean {
  if (IMAGE_HOST.test(url)) return true
  try {
    const parsed = new URL(url)
    return IMAGE_PATH.test(parsed.pathname)
  } catch {
    return false
  }
}

/** Decides what a plain-text paste means. Pure, so it is tested directly. */
export function planPaste(text: string, hasSelection: boolean): PastePlan {
  const trimmed = text.trim()
  if (BARE_URL.test(trimmed) && !/\s/.test(trimmed)) {
    if (looksLikeImageUrl(trimmed)) {
      return { kind: "import-image", url: trimmed }
    }
    if (hasSelection) return { kind: "link-selection", url: trimmed }
  }
  return { kind: "text", text }
}

/**
 * Reduces pasted HTML to what the article schema understands.
 *
 * Everything Word and Docs use to describe a *document* (fonts, colours,
 * indents, `mso-` rules, `o:p` wrappers) is dropped; structure (headings,
 * lists, quotes, links, emphasis, images) is kept.
 */
export function cleanPastedHtml(html: string): string {
  if (!html) return ""
  let output = html
  // Word ships conditional comments and an XML namespace block.
  output = output.replace(/<!--[\s\S]*?-->/g, "")
  output = output.replace(/<\/?(?:html|head|body|meta|link|style|title|xml)[^>]*>/gi, "")
  output = output.replace(/<\/?o:p[^>]*>/gi, "")
  // Inline formatting noise: keep the tag, drop how it is drawn.
  output = output.replace(/\s(?:style|class|lang|dir|face|size|color|align|width|height|border|cellpadding|cellspacing|mso-[a-z-]+)="[^"]*"/gi, "")
  output = output.replace(/\s(?:style|class|lang|dir|mso-[a-z-]+)='[^']*'/gi, "")
  // Word also writes attributes with no quotes at all.
  output = output.replace(/\s(?:style|class|lang|dir|face|size|color|align|mso-[a-z-]+)=[^\s>]+/gi, "")
  // Empty spans and font tags carry nothing once the attributes are gone.
  output = output.replace(/<\/?(?:span|font)[^>]*>/gi, "")
  // Word marks list paragraphs with a bullet character; the list tag is enough.
  output = output.replace(/(<li[^>]*>)\s*[•·▪◦]\s*/gi, "$1")
  output = output.replace(/^[\s]*[•·▪◦][\s]*/gm, "")
  output = output.replace(/(?:&nbsp;){2,}/g, " ")
  return output.trim()
}

/** Fetches a pasted image through the studio so it is stored, not hotlinked. */
export async function importRemoteImage(
  url: string,
): Promise<{ ok: true; asset: { url: string; width: number; height: number; publicId: string; format: string } } | { ok: false; error: string }> {
  try {
    const response = await fetch("/api/studio/import-image", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url }),
    })
    const body = (await response.json()) as {
      ok?: boolean
      error?: string
      asset?: { url: string; width: number; height: number; publicId: string; format: string }
    }
    if (response.ok && body.ok && body.asset) return { ok: true, asset: body.asset }
    return { ok: false, error: body.error ?? "That image could not be imported." }
  } catch {
    return { ok: false, error: "Could not reach the server. Check your connection." }
  }
}
