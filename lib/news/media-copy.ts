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

  const copied = await Promise.all(
    capped.map(async (item): Promise<InlineMedia | null> => {
      if (item.kind === "video") return item

      try {
        const result = await copyImage(item.src)
        const url = typeof result === "string" ? result : result && "url" in result ? result.url : null
        if (!url) {
          log?.("media: picture could not be copied, dropping it")
          return null
        }
        return { ...item, src: url }
      } catch (error) {
        log?.(`media: picture copy threw (${error instanceof Error ? error.name : "unknown"})`)
        return null
      }
    }),
  )

  return copied.filter((item): item is InlineMedia => item !== null)
}
