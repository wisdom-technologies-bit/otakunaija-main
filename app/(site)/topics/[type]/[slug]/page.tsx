import type { Metadata } from "next"
import Link from "next/link"
import { notFound, permanentRedirect } from "next/navigation"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { ContributorMarkdown } from "@/components/contributors/contributor-markdown"
import { EntityInfobox, EntityTypeBadge } from "@/components/topics/entity-infobox"
import { articlesForEntity, entitiesAvailable, relatedEntities, resolveEntityBySlug } from "@/lib/entities/queries"
import { isEntityType, ENTITY_TYPE_LABELS, type EntityType } from "@/lib/entities/types"
import { sql } from "@/lib/db"
import { formatDate } from "@/lib/post-meta"

export const revalidate = 300

type Params = { type: string; slug: string }

/** Merged entities 301 to the survivor; hidden ones 404. */
export async function generateMetadata({ params }: { params: Promise<Params> }): Promise<Metadata> {
  const { type, slug } = await params
  if (!isEntityType(type)) return { title: "Not found" }
  const found = await resolveEntityBySlug(type, slug)
  if (!found || found.entity.status === "hidden") return { title: "Not found", robots: { index: false } }
  const entity = found.entity
  const thin = !entity.summary && !entity.imageUrl
  const canonical = `/topics/${entity.type}/${entity.slug}`
  return {
    title: entity.name,
    description: entity.summary ?? `${ENTITY_TYPE_LABELS[entity.type]} on OtakuNaija.`,
    alternates: { canonical },
    robots: thin ? { index: false, follow: true } : undefined,
    openGraph: {
      title: entity.name,
      description: entity.summary ?? undefined,
      images: entity.imageUrl ? [{ url: entity.imageUrl, alt: entity.imageAlt ?? entity.name }] : undefined,
      type: "article",
      url: canonical,
    },
  }
}

export default async function EntityPage({
  params,
  searchParams,
}: {
  params: Promise<Params>
  searchParams: Promise<{ page?: string }>
}) {
  const { type, slug } = await params
  if (!isEntityType(type)) notFound()
  if (!(await entitiesAvailable())) notFound()

  const found = await resolveEntityBySlug(type as EntityType, slug)
  if (!found) notFound()
  if (found.merged) permanentRedirect(`/topics/${found.entity.type}/${found.entity.slug}`)
  if (found.entity.status === "hidden" || found.entity.status === "pending") notFound()

  const entity = found.entity
  const { page: pageParam } = await searchParams
  const page = Math.max(1, Number(pageParam ?? 1) || 1)

  const [articles, related, series] = await Promise.all([
    articlesForEntity(entity.id, { page, pageSize: 12 }),
    relatedEntities(entity.id, 8),
    entity.siteSeriesId
      ? (sql`SELECT id, title, slug FROM series WHERE id = ${entity.siteSeriesId} LIMIT 1` as unknown as Promise<
          { id: number; title: string; slug: string }[]
        >)
      : Promise.resolve([]),
  ])

  const pages = Math.max(1, Math.ceil(articles.total / 12))
  const jsonLd = buildJsonLd(entity, articles.rows.length)

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <nav aria-label="Breadcrumb" className="text-xs text-muted-foreground">
          <ol className="flex flex-wrap items-center gap-1">
            <li>
              <Link href="/" className="underline">
                Home
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href="/topics" className="underline">
                Topics
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href={`/topics?type=${entity.type}`} className="underline">
                {ENTITY_TYPE_LABELS[entity.type]}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li aria-current="page">{entity.name}</li>
          </ol>
        </nav>

        <header className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-start">
          {entity.imageUrl ? (
            <div className="w-32 shrink-0 overflow-hidden rounded-xl bg-muted sm:w-40">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={entity.imageUrl}
                alt={entity.imageAlt ?? entity.name}
                width={320}
                height={420}
                className="h-auto w-full object-cover"
              />
            </div>
          ) : null}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <EntityTypeBadge type={entity.type} />
              {entity.nativeName ? <span className="text-sm text-muted-foreground">{entity.nativeName}</span> : null}
            </div>
            <h1 className="mt-1 font-display text-3xl font-bold tracking-tight sm:text-4xl">{entity.name}</h1>
            {entity.summary ? <p className="mt-2 max-w-2xl text-base text-muted-foreground">{entity.summary}</p> : null}
            {series[0] ? (
              <Link
                href={`/episodes/${series[0].slug}`}
                className="studio-tap mt-3 inline-flex rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
              >
                Watch on OtakuNaija
              </Link>
            ) : null}
          </div>
        </header>

        <div className="mt-6 grid gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="min-w-0">
            {entity.bodyMd ? (
              <article className="prose prose-neutral max-w-none dark:prose-invert">
                <ContributorMarkdown markdown={entity.bodyMd} />
              </article>
            ) : null}

            <section className="mt-8" aria-labelledby="articles-heading">
              <h2 id="articles-heading" className="font-display text-lg font-semibold">
                Articles about {entity.name}
              </h2>
              {articles.rows.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">No published article mentions this yet.</p>
              ) : (
                <ul className="mt-3 divide-y divide-border">
                  {articles.rows.map((article) => (
                    <li key={article.id} className="py-3">
                      <Link href={`/blog/${article.slug}`} className="font-medium hover:underline">
                        {article.title}
                      </Link>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {formatDate(article.publishedAt)}
                        {article.excerpt ? ` · ${article.excerpt.slice(0, 140)}` : ""}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
              {pages > 1 ? (
                <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pages">
                  {page > 1 ? (
                    <Link href={`/topics/${entity.type}/${entity.slug}?page=${page - 1}`} className="rounded-md border border-border px-3 py-1.5">
                      Previous
                    </Link>
                  ) : (
                    <span />
                  )}
                  <span className="text-muted-foreground">
                    Page {page} of {pages}
                  </span>
                  {page < pages ? (
                    <Link href={`/topics/${entity.type}/${entity.slug}?page=${page + 1}`} className="rounded-md border border-border px-3 py-1.5">
                      Next
                    </Link>
                  ) : (
                    <span />
                  )}
                </nav>
              ) : null}
            </section>

            {related.length > 0 ? (
              <section className="mt-8" aria-labelledby="related-heading">
                <h2 id="related-heading" className="font-display text-lg font-semibold">
                  Related
                </h2>
                <ul className="mt-3 flex flex-wrap gap-2">
                  {related.map((item) => (
                    <li key={item.id}>
                      <Link
                        href={`/topics/${item.type}/${item.slug}`}
                        className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm hover:bg-muted"
                      >
                        <span className="text-[10px] uppercase tracking-wide text-muted-foreground">
                          {ENTITY_TYPE_LABELS[item.type]}
                        </span>
                        {item.name}
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}
          </div>

          <div className="lg:sticky lg:top-20 lg:self-start">
            <EntityInfobox entity={entity} />
          </div>
        </div>
      </main>
      <SiteFooter />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
    </>
  )
}

function buildJsonLd(entity: NonNullable<Awaited<ReturnType<typeof resolveEntityBySlug>>>["entity"], articleCount: number) {
  const base = "https://otakunaija.com"
  const url = `${base}/topics/${entity.type}/${entity.slug}`
  const typeMap: Record<string, string> = {
    anime: "TVSeries",
    manga: "Book",
    person: "Person",
    studio: "Organization",
    company: "Organization",
    character: "Person",
    event: "Event",
    topic: "Thing",
  }
  const graph: Record<string, unknown>[] = [
    {
      "@type": typeMap[entity.type] ?? "Thing",
      "@id": url,
      name: entity.name,
      alternateName: [entity.nativeName, ...entity.aliases].filter(Boolean),
      description: entity.summary ?? undefined,
      image: entity.imageUrl ?? undefined,
      url,
      inLanguage: "en",
    },
    {
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "Home", item: base },
        { "@type": "ListItem", position: 2, name: "Topics", item: `${base}/topics` },
        { "@type": "ListItem", position: 3, name: ENTITY_TYPE_LABELS[entity.type], item: `${base}/topics?type=${entity.type}` },
        { "@type": "ListItem", position: 4, name: entity.name, item: url },
      ],
    },
  ]
  if (articleCount === 0) graph[0].description = entity.summary ?? `${ENTITY_TYPE_LABELS[entity.type]} on OtakuNaija.`
  return { "@context": "https://schema.org", "@graph": graph }
}
