import type { Metadata } from "next"
import Link from "next/link"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { EntityTypeBadge } from "@/components/topics/entity-infobox"
import { entitiesAvailable, listEntities } from "@/lib/entities/queries"
import { ENTITY_TYPES, ENTITY_TYPE_LABELS, isEntityType } from "@/lib/entities/types"

export const revalidate = 300

export const metadata: Metadata = {
  title: "Topics",
  description: "Anime, manga, people and studios on OtakuNaija, with every article about them.",
  alternates: { canonical: "/topics" },
}

/** The index: every active entity, filtered by type, searchable. */
export default async function TopicsPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; q?: string; page?: string }>
}) {
  const params = await searchParams
  const type = isEntityType(params.type) ? params.type : null
  const query = (params.q ?? "").trim()
  const page = Math.max(1, Number(params.page ?? 1) || 1)

  const available = await entitiesAvailable()
  const list = available ? await listEntities({ query, type, status: "active", page, pageSize: 36 }) : null

  return (
    <>
      <SiteHeader />
      <main className="mx-auto max-w-5xl px-4 py-8 sm:px-6">
        <h1 className="font-display text-3xl font-bold tracking-tight">Topics</h1>
        <p className="mt-2 max-w-2xl text-sm text-muted-foreground">
          Everything the site writes about, and every article about it.
        </p>

        {!available ? (
          <p className="mt-6 text-sm text-muted-foreground">Topics are being set up. Check back soon.</p>
        ) : (
          <>
            <nav className="mt-5 flex flex-wrap gap-1.5" aria-label="Entity types">
              <Link
                href="/topics"
                aria-current={!type ? "page" : undefined}
                className={`rounded-full border px-3 py-1 text-sm ${!type ? "border-primary bg-primary/10 font-medium" : "border-border"}`}
              >
                All
              </Link>
              {ENTITY_TYPES.map((value) => (
                <Link
                  key={value}
                  href={`/topics?type=${value}`}
                  aria-current={type === value ? "page" : undefined}
                  className={`rounded-full border px-3 py-1 text-sm ${type === value ? "border-primary bg-primary/10 font-medium" : "border-border"}`}
                >
                  {ENTITY_TYPE_LABELS[value]}
                </Link>
              ))}
            </nav>

            <form method="get" className="mt-4 flex gap-2" role="search">
              {type ? <input type="hidden" name="type" value={type} /> : null}
              <label className="min-w-0 flex-1">
                <span className="sr-only">Search topics</span>
                <input
                  name="q"
                  defaultValue={query}
                  placeholder="Search a name"
                  className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
                />
              </label>
              <button type="submit" className="rounded-md border border-border px-3 py-2 text-sm font-medium">
                Search
              </button>
            </form>

            {list && list.rows.length === 0 ? (
              <p className="mt-6 text-sm text-muted-foreground">Nothing matches that search yet.</p>
            ) : null}

            {list && list.rows.length > 0 ? (
              <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
                {list.rows.map((entity) => (
                  <li key={entity.id}>
                    <Link
                      href={`/topics/${entity.type}/${entity.slug}`}
                      className="block overflow-hidden rounded-xl border border-border transition-colors hover:bg-muted/50"
                    >
                      {entity.imageUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={entity.imageUrl}
                          alt={entity.imageAlt ?? entity.name}
                          width={320}
                          height={220}
                          loading="lazy"
                          className="h-32 w-full bg-muted object-cover"
                        />
                      ) : (
                        <div className="h-32 w-full bg-muted" aria-hidden="true" />
                      )}
                      <div className="p-2.5">
                        <EntityTypeBadge type={entity.type} />
                        <p className="mt-1 truncate text-sm font-medium">{entity.name}</p>
                        {entity.nativeName ? (
                          <p className="truncate text-xs text-muted-foreground">{entity.nativeName}</p>
                        ) : null}
                      </div>
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}

            {list && list.total > list.pageSize ? (
              <nav className="mt-6 flex items-center justify-between text-sm" aria-label="Pages">
                {list.page > 1 ? (
                  <Link
                    href={`/topics?${new URLSearchParams({ ...(type ? { type } : {}), ...(query ? { q: query } : {}), page: String(list.page - 1) }).toString()}`}
                    className="rounded-md border border-border px-3 py-1.5"
                  >
                    Previous
                  </Link>
                ) : (
                  <span />
                )}
                <span className="text-muted-foreground">
                  Page {list.page} of {Math.max(1, Math.ceil(list.total / list.pageSize))}
                </span>
                {list.page * list.pageSize < list.total ? (
                  <Link
                    href={`/topics?${new URLSearchParams({ ...(type ? { type } : {}), ...(query ? { q: query } : {}), page: String(list.page + 1) }).toString()}`}
                    className="rounded-md border border-border px-3 py-1.5"
                  >
                    Next
                  </Link>
                ) : (
                  <span />
                )}
              </nav>
            ) : null}
          </>
        )}
      </main>
      <SiteFooter />
    </>
  )
}
