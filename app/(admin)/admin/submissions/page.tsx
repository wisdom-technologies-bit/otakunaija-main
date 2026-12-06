import type { Metadata } from "next"
import Link from "next/link"
import { getQueueCounts, listReviewQueue } from "@/lib/contributors/admin-queries"
import { BLOG_CATEGORIES } from "@/lib/posts"
import { TRUST_LEVEL_LABELS, type TrustLevel } from "@/lib/contributors/constants"
import { formatDate } from "@/lib/posts"
import { requireAdminSession } from "@/lib/contributors/session"

export const metadata = { title: "Submissions" }
export const dynamic = "force-dynamic"

const STATUSES = [
  { value: "submitted", label: "Waiting for review" },
  { value: "changes_requested", label: "Changes requested" },
  { value: "approved", label: "Published" },
  { value: "rejected", label: "Rejected" },
  { value: "withdrawn", label: "Withdrawn" },
  { value: "unpublished", label: "Unpublished" },
  { value: "draft", label: "Drafts" },
  { value: "all", label: "Everything" },
]

export default async function AdminSubmissionsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; category?: string; contributor?: string; trust?: string; flagged?: string }>
}) {
  await requireAdminSession()
  const sp = await searchParams
  const status = sp.status ?? "submitted"
  const trust = sp.trust ? Number(sp.trust) : undefined

  const [rows, counts] = await Promise.all([
    listReviewQueue({
      status,
      category: sp.category,
      contributor: sp.contributor,
      trustLevel: Number.isInteger(trust) ? trust : undefined,
      flagged: sp.flagged === "1",
    }),
    getQueueCounts(),
  ])

  const query = (patch: Record<string, string | undefined>) => {
    const params = new URLSearchParams()
    const merged = {
      status,
      category: sp.category,
      contributor: sp.contributor,
      trust: sp.trust,
      flagged: sp.flagged,
      ...patch,
    }
    for (const [key, value] of Object.entries(merged)) {
      if (value) params.set(key, value)
    }
    return `/admin/submissions?${params.toString()}`
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold md:text-3xl">Submissions</h1>
        <p className="text-sm text-muted-foreground">
          {counts.submitted ?? 0} waiting · {counts.changes_requested ?? 0} with changes · {counts.total} total
        </p>
      </div>

      <div className="flex flex-wrap gap-2">
        {STATUSES.map((item) => (
          <Link
            key={item.value}
            href={query({ status: item.value })}
            className={
              status === item.value
                ? "rounded-full border border-primary bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary"
                : "rounded-full border border-border px-3 py-1.5 text-xs font-medium text-foreground/70 hover:bg-card"
            }
          >
            {item.label}
            {counts[item.value] ? ` (${counts[item.value]})` : ""}
          </Link>
        ))}
      </div>

      <form className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4" action="/admin/submissions">
        <input type="hidden" name="status" value={status} />
        <div>
          <label htmlFor="contributor" className="block text-xs font-medium text-foreground/70">
            Contributor
          </label>
          <input
            id="contributor"
            name="contributor"
            defaultValue={sp.contributor ?? ""}
            placeholder="name or email"
            className="mt-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
          />
        </div>
        <div>
          <label htmlFor="category" className="block text-xs font-medium text-foreground/70">
            Category
          </label>
          <select
            id="category"
            name="category"
            defaultValue={sp.category ?? ""}
            className="mt-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
          >
            <option value="">Any</option>
            {BLOG_CATEGORIES.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="trust" className="block text-xs font-medium text-foreground/70">
            Trust level
          </label>
          <select
            id="trust"
            name="trust"
            defaultValue={sp.trust ?? ""}
            className="mt-1 rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
          >
            <option value="">Any</option>
            <option value="0">New</option>
            <option value="1">Proven</option>
            <option value="2">Trusted</option>
          </select>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" name="flagged" value="1" defaultChecked={sp.flagged === "1"} />
          Flagged only
        </label>
        <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground">
          Filter
        </button>
      </form>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">Nothing here.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      href={`/admin/submissions/${row.id}`}
                      className="line-clamp-1 text-sm font-semibold hover:text-primary"
                    >
                      {row.title || "Untitled"}
                    </Link>
                    {row.post_id ? (
                      <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider">
                        Edit
                      </span>
                    ) : null}
                    {row.flagged ? (
                      <span className="rounded-full bg-orange-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-orange-600 dark:text-orange-400">
                        Flagged
                      </span>
                    ) : null}
                    <span className="rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-foreground/60">
                      {row.status.replace("_", " ")}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {row.contributor_display_name} ·{" "}
                    {TRUST_LEVEL_LABELS[(row.contributor_trust_level as TrustLevel) ?? 0]} · {row.word_count} words ·{" "}
                    {row.category ?? "no category"} ·{" "}
                    {row.submitted_at ? formatDate(row.submitted_at) : "not submitted"}
                  </p>
                </div>
                <Link
                  href={`/admin/submissions/${row.id}`}
                  className="rounded-md border border-border px-2.5 py-1 text-xs font-medium hover:bg-background"
                >
                  Review
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
