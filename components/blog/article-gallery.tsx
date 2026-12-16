import type { GalleryImage } from "@/lib/inline-media"

/**
 * A set of pictures the source published together.
 *
 * No JavaScript: a thumbnail is a link to an element with an id, and the
 * overlay only exists while that id is the URL fragment (the same trick the
 * studio's reader figure uses). The arrows inside the overlay are links to the
 * next and previous ids, so stepping through costs no script either, and the
 * full-size picture is only downloaded when a reader opens it.
 */
export function ArticleGallery({ id, images }: { id: string; images: GalleryImage[] }) {
  if (images.length < 2) return null
  const total = images.length

  return (
    <figure className="my-8">
      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {images.map((image, index) => (
          <li key={image.src}>
            <a
              href={`#${id}-${index + 1}`}
              className="reader-figure-link"
              aria-label={`Open picture ${index + 1} of ${total}`}
            >
              <span className="block overflow-hidden rounded-lg border border-border">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={image.src}
                  alt={image.alt ?? ""}
                  loading="lazy"
                  decoding="async"
                  className="aspect-square h-full w-full object-cover"
                />
              </span>
            </a>
          </li>
        ))}
      </ul>

      {images.map((image, index) => (
        <div
          key={`${image.src}-lightbox`}
          id={`${id}-${index + 1}`}
          className="reader-lightbox"
          role="dialog"
          aria-label={image.alt || `Picture ${index + 1} of ${total}`}
        >
          <a href="#" className="reader-lightbox-close" aria-label="Close picture">
            ✕
          </a>
          {index > 0 ? (
            <a href={`#${id}-${index}`} className="reader-lightbox-nav reader-lightbox-prev" aria-label="Previous picture">
              ‹
            </a>
          ) : null}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={image.src} alt={image.alt ?? ""} />
          {index < total - 1 ? (
            <a
              href={`#${id}-${index + 2}`}
              className="reader-lightbox-nav reader-lightbox-next"
              aria-label="Next picture"
            >
              ›
            </a>
          ) : null}
          <p className="reader-lightbox-count">
            {index + 1} / {total}
          </p>
          {image.caption || image.credit ? (
            <p className="reader-lightbox-caption">
              {image.caption}
              {image.caption && image.credit ? " — " : null}
              {image.credit ? <span className="italic">{image.credit}</span> : null}
            </p>
          ) : null}
        </div>
      ))}

      <figcaption className="mt-2 text-xs text-muted-foreground">{total} pictures</figcaption>
    </figure>
  )
}
