"use client"

import { useState, useTransition } from "react"
import { setReportStatusAction } from "@/app/actions/article-feedback"
import type { ErrorReport, ErrorReportStatus } from "@/lib/studio/error-reports"

// Value import kept out of the client bundle: lib/studio/error-reports opens the
// database, and this component must never pull `pg` into the browser.
const STATUSES: ErrorReportStatus[] = ["new", "accepted", "rejected", "duplicate"]

/**
 * The reader error-report queue.
 *
 * Prompt 54 Part 3.3. Staff only. A report is a lead, never a publication: the
 * only actions here are "accept" (someone will write a correction), "reject",
 * "duplicate" and a link into the article. Nothing reaches the reader.
 */

const DATE_FORMAT = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Lagos",
})

export function ErrorReportsInbox({
  reports,
  filter,
}: {
  reports: ErrorReport[]
  filter: ErrorReportStatus | "all"
}) {
  const [pendingId, setPendingId] = useState<number | null>(null)
  const [error, setError] = useState("")
  const [, startTransition] = useTransition()

  function setStatus(id: number, status: ErrorReportStatus) {
    setError("")
    setPendingId(id)
    startTransition(async () => {
      const result = await setReportStatusAction({ id, status })
      setPendingId(null)
      if (result.ok) window.location.reload()
      else setError(result.error)
    })
  }

  if (reports.length === 0) {
    return (
      <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
        No reports {filter === "all" ? "at all" : `with status “${filter}”`}.
      </p>
    )
  }

  return (
    <div className="space-y-3">
      {error ? (
        <p className="text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      <ul className="space-y-2">
        {reports.map((report) => (
          <li key={report.id} className="rounded-xl border border-border bg-card p-4">
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              <span className="rounded-full border border-border px-2 py-0.5 font-semibold uppercase tracking-wide">
                {report.status}
              </span>
              <time dateTime={report.createdAt.toISOString()} className="tabular-nums">
                {DATE_FORMAT.format(report.createdAt)}
              </time>
              <a className="underline underline-offset-4" href={`/blog/${report.postSlug}`}>
                /blog/{report.postSlug}
              </a>
              {report.contact ? <span>· {report.contact}</span> : <span>· no contact</span>}
            </div>

            {report.quote ? (
              <p className="mt-2 rounded-lg border-l-2 border-primary bg-muted/60 px-3 py-2 text-xs italic text-muted-foreground">
                “{report.quote}”
              </p>
            ) : null}

            <p className="mt-2 whitespace-pre-wrap text-sm">{report.message}</p>

            <div className="mt-3 flex flex-wrap gap-2">
              {STATUSES.filter((status) => status !== report.status).map((status) => (
                <button
                  key={status}
                  type="button"
                  disabled={pendingId === report.id}
                  onClick={() => setStatus(report.id, status)}
                  className="rounded-full border border-border px-3 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
                >
                  Mark {status}
                </button>
              ))}
              <a
                href={`/admin/updates`}
                className="rounded-full bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
              >
                Write a correction
              </a>
            </div>
          </li>
        ))}
      </ul>
    </div>
  )
}
