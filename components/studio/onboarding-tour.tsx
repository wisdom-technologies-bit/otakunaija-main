"use client"

/**
 * First-run tour for a new contributor.
 *
 * Prompt 54 Part 1.1. Five steps, in the order a writer meets them: write,
 * images and credits, checks, review, views and earnings. It can be skipped at
 * any point, and completion is stored SERVER-SIDE on the contributor
 * (`contributors.onboarded_at`), not in localStorage, so a new phone does not
 * replay it and clearing the browser does not lose the fact.
 *
 * `ReplayTourButton` on the help page clears the flag and reloads, which is the
 * only way to see it again.
 */

import { useEffect, useRef, useState, useTransition } from "react"
import { Modal } from "@/components/studio/ui/modal"
import { markOnboardedAction, resetOnboardedAction } from "@/app/actions/handbook"

type Step = { title: string; body: string }

const STEPS: Step[] = [
  {
    title: "Write",
    body:
      "New article opens the editor. The body starts at H2 because your title is the page's only H1. Type / on an empty line for the block palette: lists, quotes, callouts, infoboxes, timelines, comparisons and spoilers.",
  },
  {
    title: "Images and credits",
    body:
      "Use the media library, never a hotlink. Every image needs alt text, and anything that is not ours needs a credit line. Cover images are asked for both.",
  },
  {
    title: "Checks",
    body:
      "The Checks panel groups findings into must fix, worth a look and nudges. Only must fix stops you submitting. Press Check links before you send it in.",
  },
  {
    title: "Review",
    body:
      "Submit for review sends it to an editor. An editor can leave comments on your text; you will see them anchored in the article and can reply. If changes are requested the article comes back to you with the note.",
  },
  {
    title: "Views and earnings",
    body:
      "Once published, your article counts qualified views. Analytics shows them and Earnings shows what they are worth. A published article can be updated by an editor, and it says so on the page.",
  },
]

export function OnboardingTour({ show }: { show: boolean }) {
  const [open, setOpen] = useState(show)
  const [step, setStep] = useState(0)
  const [, startTransition] = useTransition()
  const closing = useRef(false)

  useEffect(() => {
    if (show) setOpen(true)
  }, [show])

  function finish() {
    if (closing.current) return
    closing.current = true
    setOpen(false)
    startTransition(async () => {
      await markOnboardedAction()
    })
  }

  const current = STEPS[step]
  const last = step === STEPS.length - 1

  return (
    <Modal
      open={open}
      onClose={finish}
      title={`Welcome to the studio (${step + 1} of ${STEPS.length})`}
      description="Two minutes now saves an email later."
      footer={
        <>
          <button
            type="button"
            onClick={finish}
            className="studio-tap rounded-md px-3 py-1.5 text-sm text-muted-foreground hover:bg-muted"
          >
            Skip
          </button>
          {step > 0 ? (
            <button
              type="button"
              onClick={() => setStep((value) => Math.max(0, value - 1))}
              className="studio-tap rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted"
            >
              Back
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => (last ? finish() : setStep((value) => value + 1))}
            className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
          >
            {last ? "Start writing" : "Next"}
          </button>
        </>
      }
    >
      <div aria-live="polite">
        <h3 className="font-display text-base font-semibold">{current.title}</h3>
        <p className="mt-2 text-sm text-foreground/80">{current.body}</p>
        <ol className="mt-4 flex gap-1.5" aria-label="Tour progress">
          {STEPS.map((entry, index) => (
            <li
              key={entry.title}
              aria-current={index === step ? "step" : undefined}
              className={`h-1.5 flex-1 rounded-full ${index <= step ? "bg-primary" : "bg-muted"}`}
            />
          ))}
        </ol>
      </div>
    </Modal>
  )
}

/** Help page: clear the stored flag so the tour shows again on the Overview. */
export function ReplayTourButton() {
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<string | null>(null)

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await resetOnboardedAction()
            setMessage(result.ok ? "The tour will show on your overview." : "That could not be changed just now.")
          })
        }
        className="studio-tap rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted disabled:opacity-60"
      >
        {pending ? "Working…" : "Replay the tour"}
      </button>
      {message ? (
        <span className="text-xs text-muted-foreground" role="status">
          {message}
        </span>
      ) : null}
    </div>
  )
}
