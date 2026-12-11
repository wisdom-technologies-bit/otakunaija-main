"use client"

/**
 * "Was this helpful?" for one handbook page.
 *
 * A yes/no pair and an optional note (500 characters, plain text). It is the
 * only interactive thing on the handbook, so it is a tiny island: no editor
 * code, no form library. After an answer it replaces itself with a thank-you
 * line, because asking twice is worse than not asking.
 */

import { useState, useTransition } from "react"
import { submitHandbookFeedbackAction } from "@/app/actions/handbook"

const NOTE_MAX = 500

export function HandbookFeedback({ pageSlug }: { pageSlug: string }) {
  const [choice, setChoice] = useState<boolean | null>(null)
  const [note, setNote] = useState("")
  const [done, setDone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function submit(helpful: boolean, withNote: boolean) {
    setChoice(helpful)
    setError(null)
    if (!withNote) {
      startTransition(async () => {
        const result = await submitHandbookFeedbackAction({ pageSlug, helpful })
        if (result.ok) setDone(true)
        else setError(result.error)
      })
    }
  }

  function sendNote() {
    if (choice === null) return
    startTransition(async () => {
      const result = await submitHandbookFeedbackAction({ pageSlug, helpful: choice, note })
      if (result.ok) setDone(true)
      else setError(result.error)
    })
  }

  if (done) {
    return (
      <p className="text-sm text-muted-foreground" role="status">
        Thanks. Editors read these.
      </p>
    )
  }

  return (
    <div className="rounded-xl border border-border bg-card/50 p-4">
      <p className="text-sm font-medium">Was this helpful?</p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => submit(true, false)}
          disabled={pending}
          aria-pressed={choice === true}
          className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary/10"
        >
          Yes
        </button>
        <button
          type="button"
          onClick={() => submit(false, true)}
          disabled={pending}
          aria-pressed={choice === false}
          className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary/10"
        >
          Not really
        </button>
        <span className="text-xs text-muted-foreground">Optional: tell us what is missing.</span>
      </div>

      {choice !== null ? (
        <div className="mt-3">
          <label htmlFor={`handbook-note-${pageSlug}`} className="sr-only">
            What could be better?
          </label>
          <textarea
            id={`handbook-note-${pageSlug}`}
            value={note}
            onChange={(event) => setNote(event.target.value.slice(0, NOTE_MAX))}
            rows={3}
            maxLength={NOTE_MAX}
            placeholder="One or two sentences is plenty."
            className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
          <div className="mt-2 flex items-center justify-between gap-3">
            <span className="text-[11px] text-muted-foreground">
              {note.length}/{NOTE_MAX}
            </span>
            <button
              type="button"
              onClick={sendNote}
              disabled={pending}
              className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground disabled:opacity-60"
            >
              {pending ? "Sending…" : "Send"}
            </button>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
