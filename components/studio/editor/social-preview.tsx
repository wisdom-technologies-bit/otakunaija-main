"use client"

import { useMemo } from "react"
import { buildPreview } from "@/lib/studio/social-preview"

/**
 * The share simulator.
 *
 * Plain markup, no images fetched beyond the cover the article already uses, and
 * no attempt to imitate a platform's exact font: the point is the strings and
 * the cut, not the pixels.
 */
export function SocialPreview({
  title,
  excerpt,
  slug,
  coverImage,
}: {
  title: string
  excerpt: string
  slug: string
  coverImage?: string | null
}) {
  const model = useMemo(
    () => buildPreview({ title, excerpt, slug, coverImage }),
    [title, excerpt, slug, coverImage],
  )

  return (
    <section className="space-y-3" aria-label="Share preview">
      <div>
        <h2 className="text-sm font-semibold">When someone shares this</h2>
        <p className="mt-0.5 break-all text-xs text-muted-foreground">{model.canonicalUrl}</p>
      </div>

      {model.warnings.length > 0 ? (
        <ul className="space-y-1">
          {model.warnings.map((warning) => (
            <li key={warning} className="rounded-md border border-orange-500/40 bg-orange-500/10 px-2.5 py-1.5 text-xs">
              {warning}
            </li>
          ))}
        </ul>
      ) : null}

      <div className="space-y-3">
        {model.cards.map((card) => (
          <article key={card.id} className="overflow-hidden rounded-xl border border-border bg-card">
            <p className="border-b border-border px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              {card.label}
            </p>
            {card.image ? (
              /* eslint-disable-next-line @next/next/no-img-element */
              <img src={card.image} alt="" className="h-28 w-full bg-muted object-cover" />
            ) : null}
            <div className="space-y-0.5 p-3">
              <p className="text-[11px] uppercase tracking-wide text-muted-foreground">{card.source}</p>
              <p className="text-sm font-semibold leading-snug">{card.title}</p>
              <p className="text-xs leading-snug text-muted-foreground">{card.description}</p>
            </div>
          </article>
        ))}
      </div>
    </section>
  )
}
