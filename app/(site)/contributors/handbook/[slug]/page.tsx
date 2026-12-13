import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { PublicContributorChrome } from "@/components/contributors/public-chrome"
import { HandbookPageView } from "@/components/contributors/handbook-page-view"
import { getHandbookPage, listPublishedHandbookPages } from "@/lib/contributors/handbook"

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const page = await getHandbookPage(slug)
  if (!page) return { title: "Handbook page not found" }
  return {
    title: `${page.title} · Writers' handbook`,
    alternates: { canonical: `/contributors/handbook/${page.slug}` },
  }
}

/** One published handbook section, rendered through the article renderer. */
export default async function HandbookSectionPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params
  const [page, pages] = await Promise.all([getHandbookPage(slug), listPublishedHandbookPages()])
  if (!page || (!page.published && !pages.some((entry) => entry.slug === page.slug))) notFound()

  return (
    <PublicContributorChrome>
      <div className="mx-auto max-w-5xl px-4 py-10 md:px-6 md:py-16">
        <Link href="/contributors/handbook" className="text-xs font-semibold uppercase tracking-wider text-primary hover:underline">
          ← Writers&rsquo; handbook
        </Link>
        <div className="mt-6">
          <HandbookPageView page={page} pages={pages} currentSlug={page.slug} hrefBase="/contributors/handbook" />
        </div>
      </div>
    </PublicContributorChrome>
  )
}
