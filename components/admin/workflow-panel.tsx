"use client"

import { useState, useTransition } from "react"
import { transitionSubmissionAction } from "@/app/actions/post-lifecycle"
import {
  liftEmbargoAction,
  publishBreakingAction,
  scheduleDocumentAction,
  setEmbargoAction,
} from "@/app/actions/schedule"
import { allowedTransitions, labelFor, statusTone, type WorkflowStatus } from "@/lib/studio/workflow"
import { DEFAULT_SCHEDULE_TZ, describeSchedule, zonedToInstant } from "@/lib/studio/schedule"

/**
 * The status panel on the admin review screen (prompt 54 Part 4.2 / 4.3 / 4.9).
 *
 * The buttons are not a hand-written list: they are `allowedTransitions`, the
 * same function the server checks, so a screen can never offer a move the
 * server would refuse.
 *
 * Scheduling is a real picker: a date, a time and a zone, with the UTC
 * equivalent shown underneath so nobody has to guess what "09:30" means. The
 * conversion is the same `zonedToInstant` the server runs, so the preview and
 * the result cannot disagree.
 */
const TONE: Record<string, string> = {
  neutral: "bg-muted text-foreground",
  progress: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  good: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  bad: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
}

const ZONES = ["Africa/Lagos", "UTC", "Europe/London", "America/New_York", "Asia/Tokyo"]

const field = "rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground"

export function WorkflowPanel({
  submissionId,
  status,
  scheduledFor,
  embargoUntil = null,
  canPublishBreaking = false,
}: {
  submissionId: number
  status: string
  scheduledFor: string | null
  embargoUntil?: string | null
  canPublishBreaking?: boolean
}) {
  const current = status as WorkflowStatus
  const options = allowedTransitions(current, "admin")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const [date, setDate] = useState("")
  const [time, setTime] = useState("")
  const [timezone, setTimezone] = useState(DEFAULT_SCHEDULE_TZ)
  const [embargoNote, setEmbargoNote] = useState("")
  const [liftReason, setLiftReason] = useState("")

  const preview = (() => {
    if (!date || !time) return null
    const at = zonedToInstant(date, time, timezone)
    if (!at) return null
    return describeSchedule(at, timezone)
  })()

  function move(to: WorkflowStatus) {
    setError(null)
    setDone(null)
    startTransition(async () => {
      const result = await transitionSubmissionAction({
        submissionId,
        to,
        note: note.trim() || undefined,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setDone(`Moved to ${labelFor(to)}.`)
    })
  }

  function schedule() {
    setError(null)
    setDone(null)
    startTransition(async () => {
      const result = await scheduleDocumentAction({ submissionId, date, time, timezone })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setDone(`Scheduled for ${result.when}.`)
    })
  }

  function embargo() {
    setError(null)
    setDone(null)
    startTransition(async () => {
      const result = await setEmbargoAction({ submissionId, date, time, timezone, note: embargoNote })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setDone(`Embargoed until ${result.when}.`)
    })
  }

  function lift() {
    setError(null)
    setDone(null)
    startTransition(async () => {
      const result = await liftEmbargoAction({ submissionId, reason: liftReason })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setDone("Embargo lifted and recorded.")
    })
  }

  function breaking() {
    setError(null)
    setDone(null)
    startTransition(async () => {
      const result = await publishBreakingAction({ submissionId })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setDone("Published as breaking. The badge lasts six hours.")
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card/40 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">Workflow</h2>
        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[statusTone(current)] ?? TONE.neutral}`}>
          {labelFor(current)}
        </span>
        {scheduledFor ? (
          <span className="text-xs text-muted-foreground">
            for {describeSchedule(new Date(scheduledFor), DEFAULT_SCHEDULE_TZ).local}
          </span>
        ) : null}
        {embargoUntil ? (
          <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-xs font-semibold text-amber-800">
            embargoed until {describeSchedule(new Date(embargoUntil), DEFAULT_SCHEDULE_TZ).local}
          </span>
        ) : null}
      </div>

      {options.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No moves are available from here.</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {options
            .filter((to) => to !== "scheduled")
            .map((to) => (
              <button
                key={to}
                type="button"
                disabled={pending}
                onClick={() => move(to)}
                className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold hover:bg-muted disabled:opacity-60"
              >
                {`Mark ${labelFor(to)}`}
              </button>
            ))}
        </div>
      )}

      <div className="mt-3 rounded-lg border border-border/70 p-2.5">
        <p className="text-xs font-semibold">Schedule</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <input
            type="date"
            value={date}
            onChange={(event) => setDate(event.target.value)}
            aria-label="Publish date"
            className={field}
          />
          <input
            type="time"
            value={time}
            onChange={(event) => setTime(event.target.value)}
            aria-label="Publish time"
            className={field}
          />
          <select
            value={timezone}
            onChange={(event) => setTimezone(event.target.value)}
            aria-label="Timezone"
            className={field}
          >
            {ZONES.map((zone) => (
              <option key={zone} value={zone}>
                {zone}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={pending || !preview}
            onClick={schedule}
            className="rounded-lg bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-60"
          >
            Schedule
          </button>
        </div>
        <p className="mt-1 text-[11px] text-muted-foreground" aria-live="polite">
          {preview ? `${preview.local} · ${preview.utc}` : "Pick a date and a time."}
        </p>
      </div>

      <div className="mt-2 rounded-lg border border-border/70 p-2.5">
        <p className="text-xs font-semibold">Embargo</p>
        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
          <input
            value={embargoNote}
            onChange={(event) => setEmbargoNote(event.target.value.slice(0, 500))}
            placeholder="Who asked for it"
            aria-label="Embargo note"
            className={`${field} min-w-[10rem] flex-1`}
          />
          <button
            type="button"
            disabled={pending || !preview || !embargoNote.trim()}
            onClick={embargo}
            className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold disabled:opacity-60"
          >
            Set embargo
          </button>
        </div>
        {embargoUntil ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
            <input
              value={liftReason}
              onChange={(event) => setLiftReason(event.target.value.slice(0, 500))}
              placeholder="Why it is being lifted"
              aria-label="Reason for lifting the embargo"
              className={`${field} min-w-[10rem] flex-1`}
            />
            <button
              type="button"
              disabled={pending || !liftReason.trim()}
              onClick={lift}
              className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold disabled:opacity-60"
            >
              Lift embargo
            </button>
          </div>
        ) : null}
      </div>

      {canPublishBreaking ? (
        <button
          type="button"
          disabled={pending}
          onClick={breaking}
          className="mt-2 rounded-lg border border-rose-300 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-800 disabled:opacity-60"
        >
          Publish as breaking
        </button>
      ) : null}

      <label className="mt-3 block text-xs text-muted-foreground">
        Note for the record (optional)
        <input
          value={note}
          onChange={(event) => setNote(event.target.value.slice(0, 1000))}
          className="mt-1 w-full rounded-lg border border-border bg-background px-2 py-1 text-xs text-foreground"
        />
      </label>

      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
      {done ? (
        <p className="mt-2 text-xs text-emerald-600 dark:text-emerald-400" role="status">
          {done}
        </p>
      ) : null}
    </section>
  )
}
