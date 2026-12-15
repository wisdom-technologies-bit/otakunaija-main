import { EmbedFacade } from "@/components/studio/render/embed-facade"
import type { InlineMedia } from "@/lib/inline-media"

/**
 * The pictures and players a rewritten news post brought with it.
 *
 * These come from the source page, not from the model, so there is no raw HTML
 * anywhere: an image is our own Cloudinary URL, and a video is a YouTube id
 * rendered by the same click-to-load facade the studio uses. An article with no
 * media renders nothing at all, which is every post written before this.
 */

function cloudinarySrcSet(src: string): string | null {
  if (!src.includes("res.cloudinary.com") || !src.includes("/upload/")) return null
  return [320, 640, 960, 1280]
    .map((width) => `${src.replace("/upload/", `/upload/f_auto,q_auto,w_${width}/`)} ${width}w`)
    .join(", ")
}

export function InlineMediaBlock({ items }: { items: InlineMedia[] }) {
  if (!items.length) return null

  return (
    <>
      {items.map((item, index) => {
        if (item.kind === "video") {
          if (!item.id) return null
          return (
            <figure key={`video-${index}`} className="my-8">
              <EmbedFacade provider={item.provider ?? "youtube"} id={item.id} hash={item.hash} />
              {item.caption ? (
                <figcaption className="mt-2 text-xs text-muted-foreground">{item.caption}</figcaption>
              ) : null}
            </figure>
          )
        }

        const srcSet = cloudinarySrcSet(item.src)
        const align = item.align
        return (
          <figure
            key={`image-${index}`}
            /* A picture the source floated keeps its wrap on desktop only: at
               lg it becomes a narrow column the following paragraphs run
               beside, and below that it stacks as a normal block. */
            className={
              align === "right"
                ? "my-6 lg:float-right lg:my-2 lg:ml-8 lg:w-[280px] lg:max-w-[45%] clear-none"
                : align === "left"
                  ? "my-6 lg:float-left lg:my-2 lg:mr-8 lg:w-[280px] lg:max-w-[45%] clear-none"
                  : "my-8 clear-both"
            }
          >
            <span className="block overflow-hidden rounded-xl border border-border">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.src}
                {...(srcSet ? { srcSet } : {})}
                sizes={align ? "(min-width: 1024px) 280px, 100vw" : "(min-width: 1024px) 800px, 100vw"}
                alt={item.alt ?? ""}
                loading="lazy"
                decoding="async"
                className="h-auto w-full"
              />
            </span>
            {item.caption || item.credit ? (
              <figcaption className="mt-2 text-xs leading-snug text-muted-foreground">
                {item.caption}
                {item.caption && item.credit ? " — " : null}
                {item.credit ? <span className="italic">{item.credit}</span> : null}
              </figcaption>
            ) : null}
          </figure>
        )
      })}
    </>
  )
}
