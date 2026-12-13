import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import {
  errorReportCounts,
  listErrorReports,
  ERROR_REPORT_STATUSES,
  type ErrorReportStatus,
} from "@/lib/studio/error-reports"
import { ErrorReportsInbox } from "@/components/admin/error-reports-inbox"

export const metadata = { title: "Reader error reports" }
export const dynamic = "force-dynamic"

/**
 * The reader error-report queue (prompt 54 Part 3.3). Staff only.
 *
 * A report is a lead, never a publication: accepting one does not touch the
 * article, and the correction is written by hand in the studio.
 */
export default async function ReportsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string }>
}) {
  await requireAdminSession()
  const { status } = await searchParams
  const filter: ErrorReportStatus | "all" = (ERROR_REPORT_STATUSES as string[]).includes(status ?? "")
    ? (status as ErrorReportStatus)
    : "all"

  const [reports, counts] = await Promise.all([listErrorReports(filter, 100), errorReportCounts()])
  const total = Object.values(counts).reduce((sum, value) => sum + value, 0)

  const chips: { key: ErrorReportStatus | "all"; label: string; count: number }[] = [
    { key: "all", label: "All", count: total },
    ...ERROR_REPORT_STATUSES.map((value) => ({
      key: value,
      label: value,
      count: counts[value],
    })),
  ]

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold md:text-3xl">Reader error reports</h1>
        <p className="text-sm text-muted-foreground">
          What readers say is wrong. Nothing here publishes anything: an accepted report still needs a correction written
          by hand in{" "}
          <Link href="/admin/updates" className="underline underline-offset-4">
            Updates and corrections
          </Link>
          .
        </p>
      </div>

      <nav aria-label="Filter by status" className="flex flex-wrap gap-2">
        {chips.map((chip) => {
          const active = filter === chip.key
          return (
            <Link
              key={chip.key}
              href={chip.key === "all" ? "/admin/reports" : `/admin/reports?status=${chip.key}`}
              aria-current={active ? "page" : undefined}
              className={`rounded-full border px-3 py-1 text-xs font-medium ${
                active ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-muted"
              }`}
            >
              {chip.label} <span className="tabular-nums opacity-70">{chip.count}</span>
            </Link>
          )
        })}
      </nav>

      <ErrorReportsInbox reports={reports} filter={filter} />
    </div>
  )
}
