import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import { sql } from "@/lib/db"
import { describeSchedule, findScheduleConflicts, DEFAULT_SCHEDULE_TZ } from "@/lib/studio/schedule"

export const dynamic = "force-dynamic"

type Row = {
  id: number
  title: string | null
  status: string
  scheduled_for: string | null
  scheduled_tz: string | null
  embargo_until: string | null
  display_name: string | null
}

export default async function AdminSchedulePage() {
  await requireAdminSession()

  const rows = (await sql`
    SELECT s.id, s.title, s.status, s.scheduled_for, s.scheduled_tz, s.embargo_until, c.display_name
      FROM contributor_submissions s
      LEFT JOIN contributors c ON c.id = s.contributor_id
     WHERE s.scheduled_for IS NOT NULL OR s.embargo_until IS NOT NULL
     ORDER BY COALESCE(s.scheduled_for, s.embargo_until) ASC
     LIMIT 200
  `) as unknown as Row[]

  const conflicts = findScheduleConflicts(
    rows.map((row) => ({ id: row.id, title: row.title, scheduledFor: row.scheduled_for })),
  )

  return (
    <main className="mx-auto w-full max-w-4xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Scheduled</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Everything waiting on the clock. Two items in the same minute are flagged, because that is
          almost always a mistake.
        </p>
      </header>

      {rows.length === 0 ? (
        <p className="rounded-lg border border-neutral-200 p-6 text-sm text-neutral-600">
          Nothing is scheduled and nothing is under embargo.
        </p>
      ) : (
        <ul className="divide-y divide-neutral-200 rounded-lg border border-neutral-200">
          {rows.map((row) => {
            const when = row.scheduled_for
              ? describeSchedule(new Date(row.scheduled_for), row.scheduled_tz || DEFAULT_SCHEDULE_TZ)
              : null
            const embargo = row.embargo_until
              ? describeSchedule(new Date(row.embargo_until), row.scheduled_tz || DEFAULT_SCHEDULE_TZ)
              : null
            const clash = conflicts.get(row.id)
            return (
              <li key={row.id} className="p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link className="font-medium underline-offset-2 hover:underline" href={`/admin/submissions/${row.id}`}>
                    {row.title || `Submission ${row.id}`}
                  </Link>
                  <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs uppercase tracking-wide text-neutral-700">
                    {row.status}
                  </span>
                </div>
                <p className="mt-1 text-sm text-neutral-600">
                  {when ? <>{`Goes live ${when.local} · ${when.utc}`}</> : "Not scheduled"}
                  {row.display_name ? <>{` · ${row.display_name}`}</> : null}
                </p>
                {embargo ? <p className="mt-1 text-sm font-medium text-amber-800">{`Embargoed until ${embargo.local}`}</p> : null}
                {clash && clash.length > 0 ? (
                  <p className="mt-1 text-sm text-red-700">
                    {`Another item is scheduled for the same minute (submission ${clash.join(", ")}).`}
                  </p>
                ) : null}
              </li>
            )
          })}
        </ul>
      )}
    </main>
  )
}
