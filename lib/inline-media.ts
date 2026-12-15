/**
 * In-article media for a rewritten news post.
 *
 * The pipeline never asks the model for pictures or players: the extractor
 * records what the source page actually had, the copier puts images on our own
 * CDN, and the publisher decides which paragraph each item follows. So a bad
 * model answer can never invent an embed, and a failed image copy can never
 * block a publish.
 *
 * Two positions are involved, and they are deliberately different:
 *   afterFraction  the item's place in the SOURCE article (0..1)
 *   afterChunk     the rewritten paragraph it follows (1..n), fixed at publish
 * The rewrite changes the number of paragraphs, so a source index would drift.
 */

export const MAX_INLINE_IMAGES = 2
export const MAX_INLINE_VIDEOS = 1
export const MAX_CAPTION_CHARS = 240
export const MAX_CREDIT_CHARS = 240
export const MAX_MEDIA_ITEMS = MAX_INLINE_IMAGES + MAX_INLINE_VIDEOS

/**
 * How the source page laid a picture out. ANN floats its portrait key visuals
 * with <figure class="fright">, so the text runs beside them; everything else
 * is a full-width block. Only "left" and "right" survive normalisation.
 */
export type MediaAlign = "left" | "right"

export function normalizeAlign(value: unknown): MediaAlign | undefined {
  return value === "left" || value === "right" ? value : undefined
}

export type InlineMedia = {
  kind: "image" | "video"
  /** Cloudinary URL for an image. Empty for a video, which is identified by id. */
  src: string
  /** Only "youtube" is allowed: it is the one provider EmbedFacade renders. */
  provider?: "youtube"
  id?: string
  alt?: string
  caption?: string | null
  credit?: string | null
  /** Floated picture from the source page. Full width when absent. */
  align?: MediaAlign
  /** Source position, 0..1. Set by the extractor. */
  afterFraction?: number
  /** Rewritten-paragraph index this follows. Set by the publisher. */
  afterChunk?: number
}

function clip(value: unknown, max: number): string {
  if (typeof value !== "string") return ""
  return value.replace(/\s+/g, " ").trim().slice(0, max)
}

function fraction(value: unknown): number | null {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  return Math.min(1, Math.max(0, parsed))
}

function chunkIndex(value: unknown): number | null {
  const parsed = Number(value)
  if (!Number.isFinite(parsed)) return null
  const whole = Math.trunc(parsed)
  return whole >= 1 ? whole : null
}

/**
 * The id of a YouTube video, from any of the shapes a news page uses:
 * /watch?v=, /embed/, /shorts/, /live/, youtu.be/. Anything else returns null,
 * so a Vimeo or an ad iframe is simply not media.
 */
export function parseYouTubeId(input: string | null | undefined): string | null {
  if (!input) return null
  let raw = input.trim()
  if (!raw) return null
  if (raw.startsWith("//")) raw = `https:${raw}`

  let url: URL
  try {
    url = new URL(raw)
  } catch {
    return null
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "")
  if (host !== "youtube.com" && host !== "m.youtube.com" && host !== "youtube-nocookie.com" && host !== "youtu.be") {
    return null
  }

  const valid = (value: string | null | undefined): string | null => {
    const candidate = (value ?? "").trim()
    return /^[A-Za-z0-9_-]{6,64}$/.test(candidate) ? candidate : null
  }

  if (host === "youtu.be") {
    return valid(url.pathname.split("/").filter(Boolean)[0])
  }

  const v = valid(url.searchParams.get("v"))
  if (v) return v

  const parts = url.pathname.split("/").filter(Boolean)
  const marker = parts[0]?.toLowerCase()
  if (marker === "embed" || marker === "shorts" || marker === "live" || marker === "v") {
    return valid(parts[1])
  }
  return null
}

/** Keeps the first `MAX_INLINE_IMAGES` pictures and `MAX_INLINE_VIDEOS` videos. */
export function capMedia(items: InlineMedia[]): InlineMedia[] {
  const out: InlineMedia[] = []
  let images = 0
  let videos = 0
  const seen = new Set<string>()

  for (const item of items) {
    const key = item.kind === "video" ? `v:${item.id ?? ""}` : `i:${item.src}`
    if (!key.endsWith(":") && seen.has(key)) continue

    if (item.kind === "video") {
      if (videos >= MAX_INLINE_VIDEOS || !item.id) continue
      videos += 1
    } else {
      if (images >= MAX_INLINE_IMAGES || !item.src) continue
      images += 1
    }

    seen.add(key)
    out.push(item)
    if (out.length >= MAX_MEDIA_ITEMS) break
  }

  return out
}

/**
 * Shape-checks anything read back from JSON (a stored rewrite, a posts row).
 * Unknown or malformed entries are dropped instead of reaching a renderer.
 */
export function normalizeInlineMedia(value: unknown): InlineMedia[] {
  if (!Array.isArray(value)) return []

  const out: InlineMedia[] = []
  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue
    const record = entry as Record<string, unknown>
    const kind = record.kind === "video" ? "video" : record.kind === "image" ? "image" : null
    if (!kind) continue

    if (kind === "video") {
      const id = parseYouTubeId(typeof record.id === "string" ? record.id : "") ??
        (/^[A-Za-z0-9_-]{6,64}$/.test(String(record.id ?? "")) ? String(record.id) : null)
      if (!id) continue
      out.push({
        kind: "video",
        src: "",
        provider: "youtube",
        id,
        caption: clip(record.caption, MAX_CAPTION_CHARS) || null,
        afterFraction: fraction(record.afterFraction) ?? undefined,
        afterChunk: chunkIndex(record.afterChunk) ?? undefined,
      })
      continue
    }

    const src = typeof record.src === "string" ? record.src.trim() : ""
    if (!/^https?:\/\//i.test(src)) continue
    out.push({
      kind: "image",
      src,
      alt: clip(record.alt, MAX_CAPTION_CHARS),
      caption: clip(record.caption, MAX_CAPTION_CHARS) || null,
      credit: clip(record.credit, MAX_CREDIT_CHARS) || null,
      align: normalizeAlign(record.align),
      afterFraction: fraction(record.afterFraction) ?? undefined,
      afterChunk: chunkIndex(record.afterChunk) ?? undefined,
    })
  }

  return capMedia(out)
}

/**
 * The paragraph chunks a legacy post is rendered from. The reader page and the
 * publisher must agree on this split, so both call this.
 */
export function splitContentChunks(content: string): string[] {
  return content
    .split("\n\n")
    .map((chunk) => chunk.trim())
    .filter((chunk) => chunk.length > 0)
}

/**
 * Maps a source position onto the rewritten article. Always lands inside the
 * body: never before the opening paragraph, never after the last one.
 */
export function chunkForFraction(afterFraction: number | undefined, chunkCount: number): number {
  const total = Math.max(1, Math.trunc(chunkCount))
  const position = fraction(afterFraction ?? 0) ?? 0
  const rounded = Math.round(position * total)
  return Math.min(Math.max(1, rounded), Math.max(1, total - 1))
}

/** Fixes each item's `afterChunk` for a given article. */
export function assignChunks(items: InlineMedia[], chunkCount: number): InlineMedia[] {
  return capMedia(items).map((item) => ({
    ...item,
    afterChunk: chunkForFraction(item.afterFraction, chunkCount),
  }))
}

/**
 * Groups stored media by the paragraph it follows. Out-of-range chunks (an
 * article edited down since publishing) fall on the last paragraph rather than
 * disappearing.
 */
export function groupMediaByChunk(items: InlineMedia[], chunkCount: number): Map<number, InlineMedia[]> {
  const groups = new Map<number, InlineMedia[]>()
  const last = Math.max(1, chunkCount)
  for (const item of capMedia(items)) {
    const target = Math.min(Math.max(1, item.afterChunk ?? 1), last)
    const list = groups.get(target) ?? []
    list.push(item)
    groups.set(target, list)
  }
  return groups
}
