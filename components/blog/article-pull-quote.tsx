import type { ReactNode } from "react"

/**
 * A pull quote: the source's own words, set apart, with who said them.
 *
 * Server component, no JavaScript. The attribution is the marker's title slot,
 * so `:::quote Hayao Miyazaki, director` puts that line under the quotation.
 */
export function ArticlePullQuote({ attribution, children }: { attribution?: string; children: ReactNode }) {
  const by = attribution?.trim()

  return (
    <figure
      data-pullquote="true"
      className="article-pull-quote-figure my-8 border-l-4 border-primary/60 pl-4 sm:pl-5"
    >
      <blockquote className="text-lg font-medium italic leading-relaxed text-foreground sm:text-xl [&>p]:my-0 [&>p+p]:mt-3">
        {children}
      </blockquote>
      {by ? (
        <figcaption className="mt-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">{by}</figcaption>
      ) : null}
    </figure>
  )
}
