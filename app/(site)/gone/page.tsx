import type { Metadata } from "next"
import Link from "next/link"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"

/**
 * The page an archived article's old address shows (prompt 54 Part 4.6).
 *
 * It answers 410 Gone, not 404: the article existed and was taken down on
 * purpose, which is a different thing to a typo. `noindex` keeps a removed
 * article out of search results, and there is no automatic redirect unless an
 * editor chose one.
 */
export const metadata: Metadata = {
  title: "This article has been removed",
  robots: { index: false, follow: false },
}

export default async function GonePage({ searchParams }: { searchParams: Promise<{ slug?: string }> }) {
  const { slug } = await searchParams

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="mx-auto w-full max-w-2xl flex-1 px-4 py-16">
        <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">410 · Gone</p>
        <h1 className="mt-2 font-display text-2xl font-bold md:text-3xl">This article has been removed</h1>
        <p className="mt-3 text-sm text-foreground/80">
          It was published here once and has since been taken down. That is deliberate, not a broken link: we keep the
          address so nobody else can reuse it.
        </p>
        {slug ? (
          <p className="mt-2 text-xs text-muted-foreground">
            Address: <span className="font-mono">/blog/{slug}</span>
          </p>
        ) : null}
        <div className="mt-6 flex flex-wrap gap-2">
          <Link
            href="/blog"
            className="rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            Read the latest articles
          </Link>
          <Link href="/" className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-muted">
            Go home
          </Link>
        </div>
      </main>
      <SiteFooter />
    </div>
  )
}
