"use client"

/**
 * The 409 dialog.
 *
 * A save came back saying the server copy moved on. Three honest choices, and
 * never a silent overwrite: keep what is on this screen, take what is on the
 * server, or look at the difference first and then decide.
 */

import { useMemo, useState } from "react"
import { Modal } from "@/components/studio/ui/modal"
import { diffLines } from "@/lib/contributors/diff"
import type { StudioConflictCopy } from "@/app/actions/studio-editor"

export function ConflictDialog({
  open,
  mine,
  theirs,
  onKeepMine,
  onTakeTheirs,
  onClose,
}: {
  open: boolean
  /** This tab's document as markdown, for the comparison. */
  mine: string
  theirs: StudioConflictCopy | null
  onKeepMine: () => void
  onTakeTheirs: () => void
  onClose: () => void
}) {
  const [view, setView] = useState<"choose" | "compare">("choose")
  const rows = useMemo(() => (theirs ? diffLines(theirs.markdown, mine) : []), [mine, theirs])

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="This draft was saved somewhere else"
      description="Another tab or device saved this draft after you opened it. Nothing has been overwritten."
      footer={
        <>
          <button type="button" onClick={onClose} className="studio-tap rounded-md border border-border px-3 py-1.5 text-sm">
            Decide later
          </button>
          <button
            type="button"
            onClick={onTakeTheirs}
            className="studio-tap rounded-md border border-border px-3 py-1.5 text-sm"
          >
            Take theirs
          </button>
          <button
            type="button"
            onClick={onKeepMine}
            className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground"
          >
            Keep mine
          </button>
        </>
      }
    >
      {view === "choose" ? (
        <div className="space-y-3 text-sm">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setView("compare")}
              className="studio-tap rounded-md border border-border px-2.5 py-1 text-xs"
            >
              Compare the two
            </button>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="font-medium">On this screen</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              The words you have been writing in this tab. Keeping them saves over the other copy.
            </p>
          </div>
          <div className="rounded-lg border border-border p-3">
            <p className="font-medium">On the server</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {theirs?.savedAt
                ? `Saved ${new Date(theirs.savedAt).toLocaleString()} (version ${theirs.version}).`
                : `Version ${theirs?.version ?? "?"}.`}{" "}
              Taking it replaces this screen.
            </p>
            {theirs?.meta.title ? (
              <p className="mt-1 truncate text-xs">Title: {theirs.meta.title}</p>
            ) : null}
          </div>
        </div>
      ) : (
        <div className="space-y-2 text-sm">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setView("choose")}
              className="studio-tap rounded-md border border-border px-2.5 py-1 text-xs"
            >
              Back to the choices
            </button>
          </div>
        <div className="max-h-[50dvh] overflow-auto rounded-lg border border-border text-xs">
          <p className="border-b border-border bg-muted/40 px-3 py-1.5 text-[11px] text-muted-foreground">
            Red is the server copy only, green is this screen only.
          </p>
          <ul className="divide-y divide-border/60">
            {rows.length === 0 ? <li className="px-3 py-2 text-muted-foreground">The two copies read the same.</li> : null}
            {rows.map((row, index) => (
              <li
                key={`${row.type}-${index}`}
                className={
                  row.type === "added"
                    ? "bg-emerald-500/10 px-3 py-1 text-emerald-700 dark:text-emerald-300"
                    : row.type === "removed"
                      ? "bg-red-500/10 px-3 py-1 text-red-700 dark:text-red-300"
                      : "px-3 py-1 text-muted-foreground"
                }
              >
                <span className="mr-1 select-none opacity-60">
                  {row.type === "added" ? "+" : row.type === "removed" ? "−" : " "}
                </span>
                {row.text || "\u00a0"}
              </li>
            ))}
          </ul>
        </div>
        </div>
      )}
    </Modal>
  )
}
