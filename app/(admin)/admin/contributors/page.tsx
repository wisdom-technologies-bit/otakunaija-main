import type { Metadata } from "next"
import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import { listContributorsForAdmin } from "@/lib/contributors/admin-queries"
import { TRUST_LEVEL_LABELS, type TrustLevel } from "@/lib/contributors/constants"
import { formatDate } from "@/lib/posts"
import { setContributorStatusAction } from "@/app/actions/admin-contributors"

export const metadata = { title: "Contributors" }
export const dynamic = "force-dynamic"

const STATUS_STYLE: Record<string, string> = {
  active: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  suspended: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  banned: "bg-destructive/15 text-destructive",
}

export default async function AdminContributorsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string }>
}) {
  await requireAdminSession()
  const { q } = await searchParams
  const rows = await listContributorsForAdmin(q)

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold md:text-3xl">Contributors</h1>
        <p className="text-sm text-muted-foreground">{rows.length} accounts</p>
      </div>

      <form action="/admin/contributors" className="flex flex-wrap items-end gap-3 rounded-xl border border-border bg-card p-4">
        <div className="min-w-0 flex-1">
          <label htmlFor="q" className="block text-xs font-medium text-foreground/70">
            Search
          </label>
          <input
            id="q"
            name="q"
            defaultValue={q ?? ""}
            placeholder="name, email or public name"
            className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
          />
        </div>
        <button type="submit" className="rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground">
          Search
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        {rows.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">No contributor accounts yet.</p>
        ) : (
          <table className="w-full min-w-[48rem] text-left text-sm">
            <thead className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
              <tr>
                <th className="px-4 py-3 font-medium">Contributor</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Trust</th>
                <th className="px-4 py-3 font-medium">Posts</th>
                <th className="px-4 py-3 font-medium">Waiting</th>
                <th className="px-4 py-3 font-medium">Last login</th>
                <th className="px-4 py-3 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {rows.map((row) => (
                <tr key={row.id}>
                  <td className="px-4 py-3">
                    <Link href={`/admin/contributors/${row.id}`} className="font-semibold hover:text-primary">
                      {row.display_name}
                    </Link>
                    <p className="text-xs text-muted-foreground">{row.email}</p>
                  </td>
                  <td className="px-4 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider ${STATUS_STYLE[row.status] ?? ""}`}
                    >
                      {row.status}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-foreground/75">
                    {TRUST_LEVEL_LABELS[(row.trust_level as TrustLevel) ?? 0]}
                  </td>
                  <td className="px-4 py-3 text-foreground/75">{row.postCount}</td>
                  <td className="px-4 py-3 text-foreground/75">{row.waitingCount}</td>
                  <td className="px-4 py-3 text-foreground/75">
                    {row.last_login_at ? formatDate(row.last_login_at) : "never"}
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        href={`/admin/contributors/${row.id}`}
                        className="rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-background"
                      >
                        Manage
                      </Link>
                      {row.status === "active" ? (
                        <form action={setContributorStatusAction}>
                          <input type="hidden" name="id" value={row.id} />
                          <input type="hidden" name="status" value="suspended" />
                          <button
                            type="submit"
                            className="rounded-md border border-orange-500/40 px-2 py-1 text-xs font-medium text-orange-600 hover:bg-orange-500/10 dark:text-orange-400"
                          >
                            Suspend
                          </button>
                        </form>
                      ) : (
                        <form action={setContributorStatusAction}>
                          <input type="hidden" name="id" value={row.id} />
                          <input type="hidden" name="status" value="active" />
                          <button
                            type="submit"
                            className="rounded-md border border-emerald-500/40 px-2 py-1 text-xs font-medium text-emerald-600 hover:bg-emerald-500/10 dark:text-emerald-400"
                          >
                            Reinstate
                          </button>
                        </form>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  )
}
