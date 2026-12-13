import type { Metadata } from "next"
import Link from "next/link"
import { PublicContributorChrome } from "@/components/contributors/public-chrome"
import { listPublishedHandbookPages } from "@/lib/contributors/handbook"

export const metadata: Metadata = {
  title: "Writers' handbook",
  description:
    "How the OtakuNaija studio works: blocks, mentions, fact boxes, timelines, comparisons, spoilers, images, the link checker and what review expects.",
  alternates: { canonical: "/contributors/handbook" },
}

/**
 * The writers' handbook, public copy.
 *
 * Since prompt 54 the text is `handbook_pages` rows an editor maintains at
 * `/admin/studio/handbook`, not JSX. This page lists the published sections;
 * each one is at /contributors/handbook/<slug>. Before the SQL is applied the
 * module falls back to the seed text, so the page never breaks.
 */
export default async function HandbookIndexPage() {
  const pages = await listPublishedHandbookPages()

  return (
    <PublicContributorChrome>
      <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributors</p>
        <h1 className="mt-2 font-display text-3xl font-bold tracking-tight md:text-4xl">Writers&rsquo; handbook</h1>
        <p className="mt-3 max-w-2xl text-sm text-muted-foreground">
          The studio, block by block. Read{" "}
          <Link href="/contributors/guidelines" className="underline">
            the guidelines
          </Link>{" "}
          for what we publish; this is how to build the article once you know.
        </p>

        <ol className="mt-10 grid gap-3 sm:grid-cols-2">
          {pages.map((page) => (
            <li key={page.slug}>
              <Link
                href={`/contributors/handbook/${page.slug}`}
                className="block h-full rounded-xl border border-border bg-card/50 p-4 transition-colors hover:border-primary/50 hover:bg-card"
              >
                <span className="font-display text-sm font-semibold">{page.title}</span>
                <span className="mt-1 block text-xs text-muted-foreground">
                  {page.updatedAt.getTime() > 0
                    ? `Updated ${page.updatedAt.toISOString().slice(0, 10)}`
                    : "Original handbook text"}
                </span>
              </Link>
            </li>
          ))}
        </ol>

        {pages.length === 0 ? (
          <p className="mt-10 text-sm text-muted-foreground">The handbook has no published pages yet.</p>
        ) : null}
      </div>
    </PublicContributorChrome>
  )
}
