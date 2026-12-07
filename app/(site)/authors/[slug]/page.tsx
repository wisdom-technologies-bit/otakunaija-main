import type { Metadata } from "next"
import Image from "next/image"
import Link from "next/link"
import { notFound } from "next/navigation"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { getPublicAuthorBySlug } from "@/lib/contributors/public"
import { countContributorPosts, listContributorPosts } from "@/lib/contributors/repo"
import { getCoverImage } from "@/lib/posts"
import { formatDate } from "@/lib/posts"

export const dynamic = "force-dynamic"

const PAGE_SIZE = 10

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>
}): Promise<Metadata> {
  const { slug } = await params
  const author = await getPublicAuthorBySlug(slug)
  if (!author) return { title: "Author not found", robots: { index: false, follow: false } }

  const count = await countContributorPosts(author.id)
  return {
    title: `${author.display_name} — OtakuNaija`,
    description: author.bio?.slice(0, 160) || `Articles by ${author.display_name} on OtakuNaija.`,
    alternates: { canonical: `/authors/${author.slug}` },
    // No author page is indexed until there is at least one published article.
    robots: count > 0 ? undefined : { index: false, follow: true },
    openGraph: {
      title: author.display_name,
      description: author.bio ?? undefined,
      type: "profile",
      url: `https://otakunaija.name.ng/authors/${author.slug}`,
      images: author.avatar_url ? [author.avatar_url] : undefined,
    },
  }
}

export default async function AuthorPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>
  searchParams: Promise<{ page?: string }>
}) {
  const { slug } = await params
  const { page } = await searchParams
  const author = await getPublicAuthorBySlug(slug)
  if (!author) notFound()

  const pageNumber = Math.max(1, Number(page ?? 1) || 1)
  const [posts, total] = await Promise.all([
    listContributorPosts(author.id, { limit: PAGE_SIZE, offset: (pageNumber - 1) * PAGE_SIZE }),
    countContributorPosts(author.id),
  ])

  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const links = author.links ?? []

  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />

      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify({
            "@context": "https://schema.org",
            "@type": "Person",
            name: author.display_name,
            url: `https://otakunaija.name.ng/authors/${author.slug}`,
            ...(author.avatar_url ? { image: author.avatar_url } : {}),
            ...(author.bio ? { description: author.bio } : {}),
            ...(links.length ? { sameAs: links.map((link) => link.url) } : {}),
            worksFor: { "@type": "Organization", name: "OtakuNaija" },
          }),
        }}
      />

      <main className="flex-1">
        <div className="mx-auto max-w-4xl px-4 py-10 md:px-6 md:py-14">
          <div className="flex flex-wrap items-start gap-5">
            <div className="relative h-20 w-20 overflow-hidden rounded-full border border-border bg-muted">
              {author.avatar_url ? (
                <Image src={author.avatar_url} alt="" fill sizes="80px" className="object-cover" />
              ) : (
                <span className="flex h-full w-full items-center justify-center font-display text-xl font-bold text-muted-foreground">
                  {author.display_name.slice(0, 1).toUpperCase()}
                </span>
              )}
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold uppercase tracking-wider text-primary">Contributor</p>
              <h1 className="mt-1 font-display text-3xl font-bold tracking-tight md:text-4xl">{author.display_name}</h1>
              {author.bio ? (
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-foreground/75">{author.bio}</p>
              ) : null}
              {links.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-3 text-sm">
                  {links.map((link) => (
                    <li key={link.url}>
                      <a
                        href={link.url}
                        target="_blank"
                        rel="nofollow ugc noopener"
                        className="font-medium text-primary underline underline-offset-2"
                      >
                        {link.label}
                      </a>
                    </li>
                  ))}
                </ul>
              ) : null}
              <p className="mt-3 text-xs text-muted-foreground">
                {total} published {total === 1 ? "article" : "articles"}
                {author.country ? ` · ${author.country}` : ""}
              </p>
            </div>
          </div>

          <section className="mt-10">
            <h2 className="font-display text-xl font-bold">Articles</h2>
            {posts.length === 0 ? (
              <p className="mt-4 rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
                Nothing published yet.
              </p>
            ) : (
              <ul className="mt-4 divide-y divide-border rounded-xl border border-border bg-card">
                {posts.map((post) => (
                  <li key={post.id} className="flex gap-4 p-4">
                    <div className="relative hidden h-20 w-32 shrink-0 overflow-hidden rounded-lg border border-border sm:block">
                      <Image
                        src={getCoverImage({ cover_image: post.cover_image, title: post.title, category: post.category })}
                        alt=""
                        fill
                        sizes="128px"
                        className="object-cover"
                      />
                    </div>
                    <div className="min-w-0">
                      <Link href={`/blog/${post.slug}`} className="font-display text-base font-semibold hover:text-primary">
                        {post.title}
                      </Link>
                      <p className="mt-1 line-clamp-2 text-sm text-foreground/70">{post.excerpt}</p>
                      <p className="mt-1.5 text-xs text-muted-foreground">
                        {post.category} · {formatDate(post.published_at)} · {post.read_time} min read
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            )}

            {pages > 1 ? (
              <nav className="mt-6 flex items-center justify-between text-sm" aria-label="Pagination">
                {pageNumber > 1 ? (
                  <Link
                    href={`/authors/${author.slug}?page=${pageNumber - 1}`}
                    className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-card"
                  >
                    Newer
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-xs text-muted-foreground">
                  Page {pageNumber} of {pages}
                </span>
                {pageNumber < pages ? (
                  <Link
                    href={`/authors/${author.slug}?page=${pageNumber + 1}`}
                    className="rounded-md border border-border px-3 py-1.5 font-medium hover:bg-card"
                  >
                    Older
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            ) : null}
          </section>
        </div>
      </main>

      <SiteFooter />
    </div>
  )
}
