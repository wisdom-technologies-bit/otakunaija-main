"use client"

import { useState, useTransition } from "react"
import { transitionSubmissionAction } from "@/app/actions/post-lifecycle"
import { allowedTransitions, labelFor, statusTone, type WorkflowStatus } from "@/lib/studio/workflow"

/**
 * The status panel on the admin review screen (prompt 54 Part 4.2 / 4.9).
 *
 * The buttons are not a hand-written list: they are `allowedTransitions`, the
 * same function the server checks, so a screen can never offer a move the
 * server would refuse. Scheduling asks for a time; everything else is one click.
 */
const TONE: Record<string, string> = {
  neutral: "bg-muted text-foreground",
  progress: "bg-sky-500/15 text-sky-700 dark:text-sky-300",
  good: "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
  warn: "bg-amber-500/15 text-amber-700 dark:text-amber-300",
  bad: "bg-rose-500/15 text-rose-700 dark:text-rose-300",
}

export function WorkflowPanel({
  submissionId,
  status,
  scheduledFor,
}: {
  submissionId: number
  status: string
  scheduledFor: string | null
}) {
  const current = status as WorkflowStatus
  const options = allowedTransitions(current, "admin")
  const [when, setWhen] = useState("")
  const [note, setNote] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function move(to: WorkflowStatus) {
    setError(null)
    setDone(null)
    startTransition(async () => {
      const result = await transitionSubmissionAction({
        submissionId,
        to,
        note: note.trim() || undefined,
        scheduleAt: to === "scheduled" ? when || null : null,
      })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setDone(`Moved to ${labelFor(to)}.`)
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
            for {new Date(scheduledFor).toLocaleString("en-NG")}
          </span>
        ) : null}
      </div>

      {options.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">No moves are available from here.</p>
      ) : (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {options.includes("scheduled") ? (
            <input
              type="datetime-local"
              value={when}
              onChange={(event) => setWhen(event.target.value)}
              aria-label="Publish at"
              className="rounded-lg border border-border bg-background px-2 py-1 text-xs"
            />
          ) : null}
          {options.map((to) => (
            <button
              key={to}
              type="button"
              disabled={pending}
              onClick={() => move(to)}
              className="rounded-lg border border-border px-2.5 py-1 text-xs font-semibold hover:bg-muted disabled:opacity-60"
            >
              {to === "scheduled" ? "Schedule" : `Mark ${labelFor(to)}`}
            </button>
          ))}
        </div>
      )}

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
