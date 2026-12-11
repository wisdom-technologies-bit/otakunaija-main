import Link from "next/link"
import { StudioRenderer } from "@/components/studio/render/document"
import { HandbookFeedback } from "@/components/contributors/handbook-feedback"
import type { HandbookPage } from "@/lib/contributors/handbook"
import { formatReleaseDate } from "@/lib/format-date"

/**
 * One handbook page, rendered through the article renderer.
 *
 * The body is the same ProseMirror document an article carries, so a handbook
 * page can hold a callout, a list or a table without a second renderer, and an
 * editor sees exactly what a writer will read.
 *
 * "Last updated" is shown for every page, from `updated_at`. The seed rows carry
 * the epoch until an editor saves them, and a page that has never been edited
 * says "Seed text" rather than "1 January 1970".
 */

function lastUpdated(page: HandbookPage): string {
  if (page.updatedAt.getTime() <= 0) return "Original handbook text"
  return `Last updated ${formatReleaseDate(page.updatedAt)}`
}

export function HandbookPageView({
  page,
  pages,
  currentSlug,
  hrefBase,
}: {
  page: HandbookPage
  pages: HandbookPage[]
  currentSlug: string
  hrefBase: string
}) {
  return (
    <div className="grid gap-10 lg:grid-cols-[220px_minmax(0,1fr)]">
      <nav aria-label="Handbook sections" className="lg:sticky lg:top-24 lg:self-start">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Sections</p>
        <ol className="mt-2 space-y-1 text-sm">
          {pages.map((entry) => {
            const active = entry.slug === currentSlug
            return (
              <li key={entry.slug}>
                <Link
                  href={`${hrefBase}/${entry.slug}`}
                  aria-current={active ? "page" : undefined}
                  className={
                    active
                      ? "block rounded-md bg-primary/10 px-2 py-1 font-medium text-primary"
                      : "block rounded-md px-2 py-1 text-foreground/80 hover:bg-muted"
                  }
                >
                  {entry.title}
                </Link>
              </li>
            )
          })}
        </ol>
      </nav>

      <article className="min-w-0">
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">{page.title}</h1>
        <p className="mt-1 text-xs text-muted-foreground" data-handbook-updated>
          {lastUpdated(page)}
          {page.updatedBy && page.updatedAt.getTime() > 0 ? ` · ${page.updatedBy}` : ""}
        </p>

        <div className="prose-anime prose prose-invert mt-6 max-w-[68ch] prose-sm md:prose-base">
          <StudioRenderer doc={page.bodyJson as { type?: string; content?: never[] }} />
        </div>

        <div className="mt-10 max-w-[68ch]">
          <HandbookFeedback pageSlug={page.slug} />
        </div>

        <nav aria-label="Previous and next section" className="mt-8 flex flex-wrap justify-between gap-3 border-t border-border pt-4 text-sm">
          {(() => {
            const index = pages.findIndex((entry) => entry.slug === currentSlug)
            const previous = index > 0 ? pages[index - 1] : null
            const next = index >= 0 && index < pages.length - 1 ? pages[index + 1] : null
            return (
              <>
                {previous ? (
                  <Link href={`${hrefBase}/${previous.slug}`} className="text-primary hover:underline">
                    ← {previous.title}
                  </Link>
                ) : (
                  <span />
                )}
                {next ? (
                  <Link href={`${hrefBase}/${next.slug}`} className="text-primary hover:underline">
                    {next.title} →
                  </Link>
                ) : null}
              </>
            )
          })()}
        </nav>
      </article>
    </div>
  )
}
