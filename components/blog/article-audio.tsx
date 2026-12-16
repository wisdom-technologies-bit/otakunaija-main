import { EmbedFacade } from "@/components/studio/render/embed-facade"
import type { InlineMedia } from "@/lib/inline-media"

/**
 * An episode or an audio file in the body.
 *
 * A file we can play ourselves gets the browser's own player with
 * `preload="none"`, so nothing is downloaded until a reader presses play. A
 * podcast host is framed through the same click-to-load facade as a video, so
 * no third-party script runs on load.
 */
export function ArticleAudio({ item }: { item: InlineMedia }) {
  if (!item.src || !item.provider) return null

  if (item.provider === "audio") {
    return (
      <figure className="my-8">
        <div className="rounded-xl border border-border bg-card p-3">
          <audio controls preload="none" src={item.src} className="w-full">
            <track kind="captions" />
          </audio>
        </div>
        {item.caption ? (
          <figcaption className="mt-2 text-xs text-muted-foreground">{item.caption}</figcaption>
        ) : null}
      </figure>
    )
  }

  return (
    <figure className="my-8">
      <EmbedFacade provider={item.provider} id="" src={item.src} />
      {item.caption ? <figcaption className="mt-2 text-xs text-muted-foreground">{item.caption}</figcaption> : null}
    </figure>
  )
}
