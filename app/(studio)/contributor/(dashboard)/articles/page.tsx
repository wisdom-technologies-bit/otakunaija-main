import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowUpDown, FileText, Plus, Search } from "lucide-react"
import { getContributor } from "@/lib/contributors/session"
import { listArticles, getStatusCounts, type ArticleRow } from "@/lib/studio/queries"
import {
  ARTICLE_SORTS,
  ARTICLE_TABS,
  tabStatuses,
  type ArticleSort,
} from "@/lib/studio/constants"
import {
  deleteDraftAction,
  duplicateDraftAction,
  startEditAction,
  withdrawSubmissionAction,
} from "@/app/actions/submissions"
import { formatDate } from "@/lib/post-meta"

/**
 * "Scheduled for 14 Dec, 09:30" in the site's own timezone.
 *
 * Uses Intl with an explicit zone rather than the browser's, so a writer abroad
 * sees the time the article actually goes live (prompt 54 Part 4.3).
 */
function formatScheduleTime(iso: string): string {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return new Intl.DateTimeFormat("en-GB", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Africa/Lagos",
    timeZoneName: "short",
  }).format(date)
}
import { EmptyState } from "@/components/studio/empty-state"

export const metadata: Metadata = {
  title: "Articles",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

const STATUS_LABEL: Record<string, string> = {
  draft: "Draft",
  submitted: "In review",
  changes_requested: "Changes requested",
  approved: "Approved",
  scheduled: "Scheduled",
  published: "Published",
  archived: "Archived",
  rejected: "Not accepted",
  withdrawn: "Withdrawn",
  unpublished: "Unpublished",
}

const STATUS_STYLE: Record<string, string> = {
  draft: "bg-muted text-foreground/70",
  submitted: "bg-primary/15 text-primary",
  changes_requested: "bg-orange-500/15 text-orange-600 dark:text-orange-300",
  approved: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  scheduled: "bg-sky-500/15 text-sky-600 dark:text-sky-300",
  published: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  archived: "bg-muted text-foreground/60",
  rejected: "bg-destructive/15 text-destructive",
  withdrawn: "bg-muted text-foreground/60",
  unpublished: "bg-muted text-foreground/60",
}

function StatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${STATUS_STYLE[status] ?? "bg-muted text-foreground/70"}`}
    >
      {STATUS_LABEL[status] ?? status}
    </span>
  )
}

function RowActions({ article }: { article: ArticleRow }) {
  const editable = article.status === "draft" || article.status === "changes_requested"
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
      {editable ? (
        <Link href={`/contributor/articles/${article.id}/edit`} className="studio-tap font-semibold text-primary hover:underline">
          Continue
        </Link>
      ) : null}
      {article.status === "submitted" || article.status === "changes_requested" ? (
        <form action={withdrawSubmissionAction}>
          <input type="hidden" name="id" value={article.id} />
          <button type="submit" className="studio-tap font-medium text-foreground/70 hover:text-foreground hover:underline">
            Withdraw
          </button>
        </form>
      ) : null}
      {(article.status === "published" || article.status === "approved") && article.postSlug ? (
        <Link href={`/blog/${article.postSlug}`} className="studio-tap font-medium text-foreground/70 hover:text-foreground hover:underline">
          View live
        </Link>
      ) : null}
      {/* 4.8: a scheduled piece says when, and the writer cannot change it. */}
      {article.status === "scheduled" ? (
        <span className="text-muted-foreground">
          {article.scheduledFor
            ? `Scheduled for ${formatScheduleTime(article.scheduledFor)}`
            : "Scheduled"}
        </span>
      ) : null}
      {(article.status === "published" || article.status === "approved") && article.postId ? (
        <form action={startEditAction}>
          <input type="hidden" name="postId" value={article.postId} />
          <button type="submit" className="studio-tap font-medium text-foreground/70 hover:text-foreground hover:underline">
            Request edit
          </button>
        </form>
      ) : null}
      <form action={duplicateDraftAction}>
        <input type="hidden" name="id" value={article.id} />
        <button type="submit" className="studio-tap font-medium text-foreground/70 hover:text-foreground hover:underline">
          Duplicate
        </button>
      </form>
      {article.status === "draft" || article.status === "withdrawn" ? (
        <form action={deleteDraftAction}>
          <input type="hidden" name="id" value={article.id} />
          <button type="submit" className="studio-tap font-medium text-destructive hover:underline">
            Delete
          </button>
        </form>
      ) : null}
    </div>
  )
}

export default async function ArticlesPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; q?: string; sort?: string; page?: string }>
}) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor%2Farticles")

  const params = await searchParams
  const tab = ARTICLE_TABS.some((entry) => entry.key === params.tab) ? (params.tab as string) : "all"
  const sort = (ARTICLE_SORTS as readonly string[]).includes(params.sort ?? "")
    ? (params.sort as ArticleSort)
    : "updated"
  const page = Math.max(1, Number(params.page ?? 1) || 1)
  const query = (params.q ?? "").slice(0, 120)

  const [counts, result] = await Promise.all([
    getStatusCounts(contributor.id),
    listArticles(contributor.id, { tab, query, sort, page }, tabStatuses(tab)),
  ])

  const totalAll = Object.values(counts).reduce((sum, value) => sum + value, 0)
  const pages = Math.max(1, Math.ceil(result.total / result.pageSize))
  const buildHref = (next: Record<string, string | number | undefined>) => {
    const search = new URLSearchParams()
    const merged = { tab, q: query, sort, page: String(page), ...next }
    for (const [key, value] of Object.entries(merged)) {
      if (value && value !== "all" && !(key === "page" && value === "1")) search.set(key, String(value))
    }
    const suffix = search.toString()
    return `/contributor/articles${suffix ? `?${suffix}` : ""}`
  }

  return (
    <div className="space-y-4">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight">Articles</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {totalAll} {totalAll === 1 ? "article" : "articles"} in total
          </p>
        </div>
        <Link
          href="/contributor/new"
          className="studio-tap inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" aria-hidden="true" /> New article
        </Link>
      </header>

      <nav aria-label="Filter by status" className="no-scrollbar -mx-1 flex gap-1 overflow-x-auto px-1 pb-1">
        {ARTICLE_TABS.map((entry) => {
          const statuses: readonly string[] = entry.statuses ?? []
          const count =
            entry.key === "all"
              ? totalAll
              : statuses.reduce((sum: number, status: string) => sum + (counts[status] ?? 0), 0)
          const active = tab === entry.key
          return (
            <Link
              key={entry.key}
              href={buildHref({ tab: entry.key, page: 1 })}
              aria-current={active ? "page" : undefined}
              className={`studio-tap shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold ${
                active
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-card text-foreground/70 hover:bg-muted"
              }`}
            >
              {entry.label}
              <span className={active ? "ml-1.5 opacity-80" : "ml-1.5 text-muted-foreground"}>{count}</span>
            </Link>
          )
        })}
      </nav>

      <form action="/contributor/articles" method="get" className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="tab" value={tab} />
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Search by title</span>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <input
            type="search"
            name="q"
            defaultValue={query}
            placeholder="Search by title"
            className="h-10 w-full rounded-lg border border-border bg-card pl-8 pr-3 text-sm outline-none focus-visible:border-primary"
          />
        </label>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
          <span className="sr-only">Sort</span>
          <select
            name="sort"
            defaultValue={sort}
            className="h-10 rounded-lg border border-border bg-card px-2 text-sm text-foreground"
          >
            <option value="updated">Last updated</option>
            <option value="title">Title</option>
            <option value="status">Status</option>
          </select>
        </label>
        <button type="submit" className="studio-tap rounded-lg border border-border bg-card px-3 text-sm font-medium">
          Apply
        </button>
      </form>

      {result.rows.length === 0 ? (
        <EmptyState
          icon={FileText}
          title={query ? `Nothing matches “${query}”` : "Nothing here yet"}
          body={query ? "Try a different word, or clear the search." : "Your first draft takes about ten minutes."}
          action={{ href: "/contributor/new", label: "Start an article" }}
        />
      ) : (
        <>
          {/* Desktop table */}
          <div className="studio-card hidden overflow-x-auto md:block">
            <table className="w-full text-left text-sm">
              <caption className="sr-only">Your articles</caption>
              <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th scope="col" className="px-4 py-2 font-semibold">Title</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Status</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Words</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Updated</th>
                  <th scope="col" className="px-4 py-2 font-semibold">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {result.rows.map((article) => (
                  <tr key={article.id}>
                    <td className="max-w-[22rem] px-4 py-3">
                      <Link href={`/contributor/articles/${article.id}/edit`} className="line-clamp-1 font-medium hover:text-primary">
                        {article.title || "Untitled draft"}
                      </Link>
                      {article.category ? (
                        <p className="text-[11px] text-muted-foreground">{article.category}</p>
                      ) : null}
                    </td>
                    <td className="px-4 py-3"><StatusBadge status={article.status} /></td>
                    <td className="px-4 py-3 tabular-nums text-muted-foreground">{article.wordCount}</td>
                    <td className="px-4 py-3 text-muted-foreground">{formatDate(article.updatedAt)}</td>
                    <td className="px-4 py-3"><RowActions article={article} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile cards */}
          <ul className="grid gap-2 md:hidden">
            {result.rows.map((article) => (
              <li key={article.id} className="studio-card p-3">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/contributor/articles/${article.id}/edit`} className="min-w-0 flex-1">
                    <p className="line-clamp-2 text-sm font-semibold">{article.title || "Untitled draft"}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {article.wordCount} words · {formatDate(article.updatedAt)}
                    </p>
                  </Link>
                  <StatusBadge status={article.status} />
                </div>
                <div className="mt-2 border-t border-border pt-2">
                  <RowActions article={article} />
                </div>
              </li>
            ))}
          </ul>

          {pages > 1 ? (
            <nav aria-label="Pagination" className="flex items-center justify-between gap-2 text-sm">
              {page > 1 ? (
                <Link href={buildHref({ page: page - 1 })} className="studio-tap rounded-lg border border-border px-3 py-2 font-medium">
                  Previous
                </Link>
              ) : (
                <span />
              )}
              <span className="text-xs text-muted-foreground">
                Page {page} of {pages}
              </span>
              {page < pages ? (
                <Link href={buildHref({ page: page + 1 })} className="studio-tap rounded-lg border border-border px-3 py-2 font-medium">
                  Next
                </Link>
              ) : (
                <span />
              )}
            </nav>
          ) : null}
        </>
      )}
    </div>
  )
}
