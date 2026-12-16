import { capMedia, normalizeInlineMedia, type InlineMedia } from "@/lib/inline-media"
import type { CopyImageLike } from "./image"

/**
 * Puts every in-body picture on our own CDN before anything is stored.
 *
 * Same rule as the cover: a picture that cannot be copied is dropped, never
 * allowed to fail the run. ANN's CDN 403s hotlinks, and a published article
 * must not point at an image we do not control, so there is no remote fallback
 * for inline media (the cover has one because it is the share card).
 *
 * Videos need no copy: only the id is stored and the facade loads on click.
 */
export async function prepareMedia(
  items: InlineMedia[],
  copyImage: (imageUrl: string | null) => Promise<CopyImageLike>,
  log?: (line: string) => void,
): Promise<InlineMedia[]> {
  const capped = capMedia(normalizeInlineMedia(items))
  if (!capped.length) return []

  const copyOne = async (src: string): Promise<string | null> => {
    try {
      const result = await copyImage(src)
      const url = typeof result === "string" ? result : result && "url" in result ? result.url : null
      if (!url) log?.("media: picture could not be copied, dropping it")
      return url
    } catch (error) {
      log?.(`media: picture copy threw (${error instanceof Error ? error.name : "unknown"})`)
      return null
    }
  }

  const copied = await Promise.all(
    capped.map(async (item): Promise<InlineMedia | null> => {
      // A player is an id and audio is a URL that is already playable: neither
      // is copied to our CDN.
      if (item.kind === "video" || item.kind === "audio") return item

      if (item.kind === "gallery") {
        const pictures = await Promise.all(
          (item.items ?? []).map(async (picture) => {
            const url = await copyOne(picture.src)
            return url ? { ...picture, src: url } : null
          }),
        )
        const kept = pictures.filter((picture): picture is NonNullable<typeof picture> => picture !== null)
        if (!kept.length) return null
        // A gallery that lost all but one picture is published as that picture.
        if (kept.length === 1) {
          const [only] = kept
          return {
            kind: "image",
            src: only.src,
            alt: only.alt,
            caption: only.caption,
            credit: only.credit,
            afterFraction: item.afterFraction,
            afterChunk: item.afterChunk,
          }
        }
        return { ...item, src: kept[0].src, items: kept }
      }

      const url = await copyOne(item.src)
      return url ? { ...item, src: url } : null
    }),
  )

  return copied.filter((item): item is InlineMedia => item !== null)
}
