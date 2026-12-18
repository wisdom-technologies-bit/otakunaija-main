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

/** Pictures are not capped: every one the source carries is kept. */
export const MAX_INLINE_VIDEOS = 1
export const MAX_CAPTION_CHARS = 240
export const MAX_CREDIT_CHARS = 240
/** Pictures that sit together in the source become one gallery. */
export const GALLERY_MIN_IMAGES = 2

/**
 * How the source page laid a picture out. ANN floats its portrait key visuals
 * with <figure class="fright">, so the text runs beside them; everything else
 * is a full-width block. Only "left" and "right" survive normalisation.
 */
export type MediaAlign = "left" | "right"

export function normalizeAlign(value: unknown): MediaAlign | undefined {
  return value === "left" || value === "right" ? value : undefined
}

export type GalleryImage = {
  src: string
  alt?: string
  caption?: string | null
  credit?: string | null
}

/** Everything the click-to-load facade knows how to draw. */
export type MediaProvider = "youtube" | "vimeo" | "x" | "instagram"

export const MEDIA_PROVIDERS: MediaProvider[] = ["youtube", "vimeo", "x", "instagram"]

export function isMediaProvider(value: unknown): value is MediaProvider {
  return typeof value === "string" && (MEDIA_PROVIDERS as string[]).includes(value)
}

/**
 * Audio is its own family: a file we can play ourselves, or a podcast host we
 * have to frame. `audio` is the only one that needs no third party at all.
 */
export type AudioProvider = "audio" | "spotify" | "apple" | "soundcloud"

export const AUDIO_PROVIDERS: AudioProvider[] = ["audio", "spotify", "apple", "soundcloud"]

export function isAudioProvider(value: unknown): value is AudioProvider {
  return typeof value === "string" && (AUDIO_PROVIDERS as string[]).includes(value)
}

export type InlineMedia = {
  kind: "image" | "video" | "gallery" | "audio"
  /**
   * Cloudinary URL for an image, empty for a video (identified by id), and the
   * first picture for a gallery, so it can be keyed and deduped.
   */
  src: string
  /** Pictures in a gallery. Absent for every other kind. */
  items?: GalleryImage[]
  /** The provider EmbedFacade can render. Anything else is dropped. */
  provider?: MediaProvider | AudioProvider
  id?: string
  /** Vimeo's unlisted-video hash, when the source link carries one. */
  hash?: string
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

  const valid = (value: string | null | undefined): string | null => {
    const candidate = (value ?? "").trim()
    return /^[A-Za-z0-9_-]{6,64}$/.test(candidate) ? candidate : null
  }

  // Some publishers wrap the player in their own page and carry the id in the
  // query string instead of pointing at youtube.com, e.g. Anime Corner's
  // /acwp-direct/youtube-iframe-handler.html?yt_embed=<id>.
  const wrapped = valid(url.searchParams.get("yt_embed"))
  if (wrapped) return wrapped

  if (host !== "youtube.com" && host !== "m.youtube.com" && host !== "youtube-nocookie.com" && host !== "youtu.be") {
    return null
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

/**
 * Keeps every picture, at most `MAX_INLINE_VIDEOS` players, and drops repeats.
 * Pictures used to be capped at two; a report with a key-visual dump lost the
 * rest, so the cap is gone and a run of pictures becomes a gallery instead.
 */
export function capMedia(items: InlineMedia[]): InlineMedia[] {
  const out: InlineMedia[] = []
  const seen = new Set<string>()
  /** One player per provider. A tweet is a link, not a player, so it is not capped. */
  const players = new Set<MediaProvider>()

  for (const item of items) {
    if (item.kind === "video") {
      if (!item.id) continue
      const provider: MediaProvider = isMediaProvider(item.provider) ? item.provider : "youtube"
      if (provider === "youtube" || provider === "vimeo") {
        if (players.has(provider)) continue
        players.add(provider)
      }
    } else if (item.kind === "gallery") {
      if ((item.items?.length ?? 0) < GALLERY_MIN_IMAGES) continue
    } else if (item.kind === "audio") {
      if (!item.src || !isAudioProvider(item.provider)) continue
    } else if (!item.src) {
      continue
    }

    const key = mediaKey(item)
    if (seen.has(key)) continue
    seen.add(key)
    out.push(item)
  }

  return out
}

function mediaKey(item: InlineMedia): string {
  if (item.kind === "video") return `v:${item.provider ?? "youtube"}:${item.id ?? ""}`
  if (item.kind === "audio") return `a:${item.provider ?? "audio"}:${item.src}`
  if (item.kind === "gallery") return `g:${(item.items ?? []).map((picture) => picture.src).join("|")}`
  return `i:${item.src}`
}

/**
 * Turns runs of pictures that sit together in the source into one gallery.
 * `fraction` is the share of the source copy that came before the picture, so
 * two figures with no paragraph between them carry the same value and join.
 * A floated picture never joins: it is laid out beside the text, not stacked.
 */
export function groupGalleries(entries: { item: InlineMedia; fraction: number }[]): InlineMedia[] {
  const out: InlineMedia[] = []
  let run: { item: InlineMedia; fraction: number }[] = []

  const flush = () => {
    if (!run.length) return
    if (run.length >= GALLERY_MIN_IMAGES) {
      out.push({
        kind: "gallery",
        src: run[0].item.src,
        items: run.map(({ item }) => ({
          src: item.src,
          alt: item.alt,
          caption: item.caption ?? null,
          credit: item.credit ?? null,
        })),
        afterFraction: run[0].fraction,
      })
    } else {
      out.push({ ...run[0].item, afterFraction: run[0].fraction })
    }
    run = []
  }

  for (const entry of entries) {
    const stackable = entry.item.kind === "image" && !entry.item.align
    if (!stackable) {
      flush()
      out.push({ ...entry.item, afterFraction: entry.fraction })
      continue
    }
    if (run.length && run[0].fraction !== entry.fraction) flush()
    run.push(entry)
  }

  flush()
  return out
}

const VIMEO_ID = /^\d{6,12}$/

/**
 * Vimeo ids are numeric. Unlisted videos carry a second segment (the hash),
 * which the player needs, so both parts are read from the same link.
 */
export function parseVimeoId(raw: string | null | undefined): { id: string; hash?: string } | null {
  const text = (raw ?? "").trim()
  if (!text) return null

  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "")
  if (host !== "vimeo.com" && host !== "player.vimeo.com") return null

  const parts = url.pathname.split("/").filter(Boolean)
  const at = parts[0]?.toLowerCase() === "video" ? 1 : 0
  const id = parts[at] ?? ""
  if (!VIMEO_ID.test(id)) return null

  const next = parts[at + 1] ?? ""
  const hash = /^[A-Za-z0-9]{6,32}$/.test(next) ? next : url.searchParams.get("h") || undefined
  return hash ? { id, hash } : { id }
}

/** Pictures inside a gallery: same rules as a single one, minus the layout. */
export function normalizeGalleryImages(value: unknown): GalleryImage[] {
  if (!Array.isArray(value)) return []

  const out: GalleryImage[] = []
  const seen = new Set<string>()

  for (const entry of value) {
    if (!entry || typeof entry !== "object") continue
    const record = entry as Record<string, unknown>
    const src = typeof record.src === "string" ? record.src.trim() : ""
    if (!/^https?:\/\//i.test(src) || seen.has(src)) continue
    seen.add(src)
    out.push({
      src,
      alt: clip(record.alt, MAX_CAPTION_CHARS),
      caption: clip(record.caption, MAX_CAPTION_CHARS) || null,
      credit: clip(record.credit, MAX_CREDIT_CHARS) || null,
    })
  }

  return out
}

/**
 * X (Twitter) status ids. ANN embeds a tweet either as an iframe
 * (platform.twitter.com/embed/Tweet.html?id=...) or as the standard
 * <blockquote class="twitter-tweet"> whose link carries /status/<id>.
 */
export function parseTweetId(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim()
  if (!text) return null
  if (/^\d{6,25}$/.test(text)) return text

  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "")
  if (host === "platform.twitter.com" || host === "syndication.twitter.com") {
    const id = (url.searchParams.get("id") ?? "").trim()
    return /^\d{6,25}$/.test(id) ? id : null
  }
  if (host !== "twitter.com" && host !== "mobile.twitter.com" && host !== "x.com") return null

  const parts = url.pathname.split("/").filter(Boolean)
  const at = parts.indexOf("status")
  const id = at >= 0 ? (parts[at + 1] ?? "") : ""
  return /^\d{6,25}$/.test(id) ? id : null
}

/** Instagram posts, reels and TV posts are identified by their shortcode. */
export function parseInstagramId(raw: string | null | undefined): string | null {
  const text = (raw ?? "").trim()
  if (!text) return null

  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }

  const host = url.hostname.toLowerCase().replace(/^www\./, "")
  if (host !== "instagram.com") return null

  const parts = url.pathname.split("/").filter(Boolean)
  const marker = parts[0]?.toLowerCase()
  if (marker !== "p" && marker !== "reel" && marker !== "reels" && marker !== "tv") return null
  const code = parts[1] ?? ""
  return /^[A-Za-z0-9_-]{5,64}$/.test(code) ? code : null
}

const AUDIO_FILE = /\.(mp3|m4a|aac|ogg|oga|opus|wav|flac)$/i

/**
 * A playable file, or a podcast host we can frame. The page URL is kept as it
 * came: the facade turns it into the host's embed URL, so nothing here has to
 * know what an Apple episode path looks like.
 */
export function parseAudioSource(raw: string | null | undefined): { provider: AudioProvider; src: string } | null {
  const text = (raw ?? "").trim()
  if (!text) return null

  let url: URL
  try {
    url = new URL(text)
  } catch {
    return null
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null

  const host = url.hostname.toLowerCase().replace(/^www\./, "")

  if (AUDIO_FILE.test(url.pathname)) return { provider: "audio", src: url.toString() }

  if (host === "open.spotify.com" || host === "play.spotify.com") {
    const parts = url.pathname.split("/").filter(Boolean)
    const at = parts[0] === "embed" ? 1 : 0
    const type = (parts[at] ?? "").toLowerCase()
    const id = parts[at + 1] ?? ""
    if (!["episode", "show", "track", "album"].includes(type) || !/^[A-Za-z0-9]{10,40}$/.test(id)) return null
    return { provider: "spotify", src: `https://open.spotify.com/${type}/${id}` }
  }

  if (host === "podcasts.apple.com" || host === "embed.podcasts.apple.com") {
    return { provider: "apple", src: url.toString() }
  }

  if (host === "soundcloud.com" || host === "m.soundcloud.com") {
    return { provider: "soundcloud", src: url.toString() }
  }
  if (host === "w.soundcloud.com") {
    const track = url.searchParams.get("url")
    return track ? { provider: "soundcloud", src: track } : null
  }

  return null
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
    const kind =
      record.kind === "video"
        ? "video"
        : record.kind === "gallery"
          ? "gallery"
          : record.kind === "audio"
            ? "audio"
            : record.kind === "image"
              ? "image"
              : null
    if (!kind) continue

    if (kind === "audio") {
      const parsed = parseAudioSource(typeof record.src === "string" ? record.src : "")
      if (!parsed) continue
      const provider: AudioProvider = isAudioProvider(record.provider) ? record.provider : parsed.provider
      // The stored src wins only when it belongs to the provider it claims.
      const src = provider === parsed.provider ? parsed.src : ""
      if (!src) continue
      out.push({
        kind: "audio",
        src,
        provider,
        caption: clip(record.caption, MAX_CAPTION_CHARS) || null,
        afterFraction: fraction(record.afterFraction) ?? undefined,
        afterChunk: chunkIndex(record.afterChunk) ?? undefined,
      })
      continue
    }

    if (kind === "video") {
      const provider: MediaProvider = isMediaProvider(record.provider) ? record.provider : "youtube"
      const rawId = String(record.id ?? "")
      const id =
        provider === "vimeo"
          ? (VIMEO_ID.test(rawId) ? rawId : parseVimeoId(rawId)?.id ?? null)
          : provider === "x"
            ? parseTweetId(rawId)
            : provider === "instagram"
              ? parseInstagramId(rawId) ?? (/^[A-Za-z0-9_-]{5,64}$/.test(rawId) ? rawId : null)
              : parseYouTubeId(rawId) ?? (/^[A-Za-z0-9_-]{6,64}$/.test(rawId) ? rawId : null)
      if (!id) continue
      const hash = provider === "vimeo" && /^[A-Za-z0-9]{6,32}$/.test(String(record.hash ?? "")) ? String(record.hash) : undefined
      out.push({
        kind: "video",
        src: "",
        provider,
        id,
        ...(hash ? { hash } : {}),
        caption: clip(record.caption, MAX_CAPTION_CHARS) || null,
        afterFraction: fraction(record.afterFraction) ?? undefined,
        afterChunk: chunkIndex(record.afterChunk) ?? undefined,
      })
      continue
    }

    if (kind === "gallery") {
      const pictures = normalizeGalleryImages(record.items)
      const timing = {
        afterFraction: fraction(record.afterFraction) ?? undefined,
        afterChunk: chunkIndex(record.afterChunk) ?? undefined,
      }

      // One surviving picture is just a picture, not a gallery.
      if (pictures.length === 1) {
        const [only] = pictures
        out.push({ kind: "image", src: only.src, alt: only.alt, caption: only.caption, credit: only.credit, ...timing })
      } else if (pictures.length >= GALLERY_MIN_IMAGES) {
        out.push({ kind: "gallery", src: pictures[0].src, items: pictures, ...timing })
      }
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
