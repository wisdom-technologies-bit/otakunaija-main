"use client"

import { useState, useTransition } from "react"
import { seedHandbookAction } from "@/app/actions/handbook"

/** Loads the twelve shipped sections into an empty table. Never overwrites. */
export function SeedHandbookButton() {
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<string | null>(null)

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await seedHandbookAction()
            setMessage(
              result.ok
                ? result.inserted === 0
                  ? "Every section was already there."
                  : `Added ${result.inserted} section${result.inserted === 1 ? "" : "s"}.`
                : (result.error ?? "That did not work."),
            )
          })
        }
        className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-60"
      >
        {pending ? "Seeding…" : "Seed from the shipped handbook"}
      </button>
      {message ? (
        <span className="text-xs text-muted-foreground" role="status">
          {message}
        </span>
      ) : null}
    </div>
  )
}
