import type { Metadata } from "next"
import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import { listEntities, pendingEntityQueue, entitiesAvailable } from "@/lib/entities/queries"
import { ENTITY_STATUSES, ENTITY_TYPES, ENTITY_TYPE_LABELS, isEntityType, isEntityStatus } from "@/lib/entities/types"
import { approveSuggestionAction, rejectSuggestionAction } from "@/app/actions/entities"
import { formatDate } from "@/lib/post-meta"

export const metadata: Metadata = { title: "Entities" }
export const dynamic = "force-dynamic"

/**
 * The entity database. Everything an editor needs to keep the knowledge layer
 * tidy: search, filter, the pending queue, and the way in to each entity.
 */
export default async function EntitiesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; type?: string; status?: string; page?: string }>
}) {
  await requireAdminSession()
  const params = await searchParams
  const query = (params.q ?? "").trim()
  const type = isEntityType(params.type) ? params.type : null
  const status = isEntityStatus(params.status) ? params.status : null
  const page = Number(params.page ?? 1) || 1

  const available = await entitiesAvailable()
  if (!available) {
    return (
      <main className="p-6">
        <h1 className="font-display text-xl font-semibold">Entities</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          The entity database is not installed yet. Run <code>docs/sql/entities-53.sql</code> and reload this page.
          Nothing on the public site is affected in the meantime.
        </p>
      </main>
    )
  }

  const [list, pending] = await Promise.all([listEntities({ query, type, status, page }), pendingEntityQueue()])

  const href = (overrides: Record<string, string | null>) => {
    const next = new URLSearchParams()
    const merged: Record<string, string | null> = { q: query || null, type, status, page: null, ...overrides }
    for (const [key, value] of Object.entries(merged)) if (value) next.set(key, value)
    const qs = next.toString()
    return `/admin/entities${qs ? `?${qs}` : ""}`
  }

  return (
    <main className="mx-auto max-w-5xl p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Entities</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {list?.total ?? 0} entit{(list?.total ?? 0) === 1 ? "y" : "ies"}. Articles point at these by ID, so a
            rename updates every article.
          </p>
        </div>
        <Link
          href="/admin/entities/new"
          className="studio-tap rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground"
        >
          New entity
        </Link>
      </div>

      {pending.length > 0 ? (
        <section className="mt-5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4">
          <h2 className="text-sm font-semibold">Contributor suggestions ({pending.length})</h2>
          <ul className="mt-2 space-y-2">
            {pending.map((entity) => (
              <li key={entity.id} className="rounded-lg border border-border bg-background p-3 text-sm">
                <p className="font-medium">
                  {entity.name}{" "}
                  <span className="text-xs font-normal text-muted-foreground">
                    {ENTITY_TYPE_LABELS[entity.type]} · suggested {formatDate(entity.createdAt)}
                  </span>
                </p>
                {typeof entity.facts.suggestion_note === "string" ? (
                  <p className="mt-1 text-xs text-muted-foreground">{entity.facts.suggestion_note}</p>
                ) : null}
                {typeof entity.facts.suggestion_anilist === "string" ? (
                  <p className="mt-1 break-all text-xs text-muted-foreground">{entity.facts.suggestion_anilist}</p>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <form action={approveSuggestionAction}>
                    <input type="hidden" name="id" value={entity.id} />
                    <button type="submit" className="studio-tap rounded-md border border-border px-2 py-1 text-xs font-medium">
                      Approve
                    </button>
                  </form>
                  <form action={rejectSuggestionAction} className="flex items-center gap-1">
                    <input type="hidden" name="id" value={entity.id} />
                    <label className="sr-only" htmlFor={`reason-${entity.id}`}>
                      Reason
                    </label>
                    <input
                      id={`reason-${entity.id}`}
                      name="reason"
                      placeholder="Reason (sent to them)"
                      className="rounded-md border border-border bg-background px-2 py-1 text-xs"
                    />
                    <button type="submit" className="studio-tap rounded-md border border-destructive/40 px-2 py-1 text-xs font-medium text-destructive">
                      Reject
                    </button>
                  </form>
                  <Link href={`/admin/entities/${entity.id}`} className="text-xs text-primary underline">
                    Open
                  </Link>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <form method="get" className="mt-5 flex flex-wrap gap-2">
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search entities</span>
          <input
            name="q"
            defaultValue={query}
            placeholder="Search name, native name or alias"
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
        <label>
          <span className="sr-only">Type</span>
          <select name="type" defaultValue={type ?? ""} className="rounded-md border border-border bg-background px-2 py-2 text-sm">
            <option value="">All types</option>
            {ENTITY_TYPES.map((value) => (
              <option key={value} value={value}>
                {ENTITY_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="sr-only">Status</span>
          <select name="status" defaultValue={status ?? ""} className="rounded-md border border-border bg-background px-2 py-2 text-sm">
            <option value="">All statuses</option>
            {ENTITY_STATUSES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="studio-tap rounded-md border border-border px-3 py-2 text-sm font-medium">
          Filter
        </button>
      </form>

      {list && list.rows.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">Nothing matches. Try a different search.</p>
      ) : null}

      {list && list.rows.length > 0 ? (
        <ul className="mt-4 divide-y divide-border rounded-xl border border-border">
          {list.rows.map((entity) => (
            <li key={entity.id} className="flex items-center gap-3 p-3">
              {entity.imageUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={entity.imageUrl} alt={entity.imageAlt ?? ""} width={36} height={48} className="h-12 w-9 rounded bg-muted object-cover" />
              ) : (
                <span className="h-12 w-9 rounded bg-muted" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">
                  {entity.name}
                  {entity.status !== "active" ? (
                    <span className="ml-2 rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase tracking-wide text-muted-foreground">
                      {entity.status}
                    </span>
                  ) : null}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  {ENTITY_TYPE_LABELS[entity.type]}
                  {entity.nativeName ? ` · ${entity.nativeName}` : ""}
                  {entity.summary ? ` · ${entity.summary}` : ""}
                </p>
              </div>
              <Link href={`/admin/entities/${entity.id}`} className="studio-tap rounded-md border border-border px-2 py-1 text-xs">
                Edit
              </Link>
              {entity.status === "active" ? (
                <Link href={`/topics/${entity.type}/${entity.slug}`} className="text-xs text-primary underline">
                  View
                </Link>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}

      {list && list.total > list.pageSize ? (
        <nav className="mt-5 flex items-center justify-between text-sm" aria-label="Pages">
          {list.page > 1 ? (
            <Link href={href({ page: String(list.page - 1) })} className="rounded-md border border-border px-3 py-1.5">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {list.page} of {Math.max(1, Math.ceil(list.total / list.pageSize))}
          </span>
          {list.page * list.pageSize < list.total ? (
            <Link href={href({ page: String(list.page + 1) })} className="rounded-md border border-border px-3 py-1.5">
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </main>
  )
}
