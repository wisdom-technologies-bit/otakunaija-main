"use client"

import { useState, useTransition } from "react"
import { Archive, RotateCcw } from "lucide-react"
import { archivePostAction, restorePostAction } from "@/app/actions/post-lifecycle"
import { Modal } from "@/components/studio/ui/modal"

/**
 * Archive, and unarchive (prompt 54 Part 4.6).
 *
 * "Unpublish" used to mean delete, which threw the words away. Archiving asks
 * for a reason (so the archive is useful) and offers an optional replacement
 * address, which decides whether the old URL answers 410 Gone or 301 to the new
 * one. Permanent delete stays a separate, confirmed action.
 */
export function ArchivePostButton({ id, title }: { id: number; title: string }) {
  const [open, setOpen] = useState(false)
  const [reason, setReason] = useState("")
  const [replacedBy, setReplacedBy] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [done, setDone] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function submit() {
    setError(null)
    startTransition(async () => {
      const result = await archivePostAction({ postId: id, reason, replacedBy })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setDone(result.message)
      setOpen(false)
    })
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted-foreground hover:bg-amber-500/10 hover:text-amber-600"
        aria-label={`Archive ${title}`}
        title="Archive (the URL answers 410 Gone)"
      >
        <Archive className="h-4 w-4" />
      </button>
      {done ? (
        <span role="status" className="text-[11px] text-muted-foreground">
          {done}
        </span>
      ) : null}

      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Archive this article"
        description="The article leaves the site, its words go to the archive, and the address is kept so nothing else can take it."
        size="sm"
        footer={
          <>
            <button type="button" onClick={() => setOpen(false)} className="rounded-md border border-border px-3 py-1.5 text-sm">
              Cancel
            </button>
            <button
              type="button"
              disabled={pending}
              onClick={submit}
              className="rounded-md bg-amber-600 px-3 py-1.5 text-sm font-semibold text-white disabled:opacity-60"
            >
              {pending ? "Archiving…" : "Archive"}
            </button>
          </>
        }
      >
        <div className="space-y-3">
          <label className="block">
            <span className="text-xs font-medium">Reason (kept in the archive)</span>
            <input
              value={reason}
              onChange={(event) => setReason(event.target.value.slice(0, 300))}
              placeholder="Merged into another article"
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium">Replacement slug (optional)</span>
            <input
              value={replacedBy}
              onChange={(event) => setReplacedBy(event.target.value.slice(0, 200))}
              placeholder="the-article-that-replaces-it"
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            />
            <span className="mt-1 block text-[11px] text-muted-foreground">
              With a replacement the old address redirects (301). Without one it answers 410 Gone.
            </span>
          </label>
          {error ? (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          ) : null}
        </div>
      </Modal>
    </>
  )
}

/** Unarchive: puts the article back as a DRAFT, never straight to published. */
export function RestorePostButton({ archiveId, title }: { archiveId: number; title: string }) {
  const [pending, startTransition] = useTransition()
  const [message, setMessage] = useState<string | null>(null)

  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() =>
          startTransition(async () => {
            const result = await restorePostAction({ postId: archiveId })
            setMessage(result.ok ? result.message : result.error)
          })
        }
        className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-xs font-medium hover:bg-muted disabled:opacity-60"
      >
        <RotateCcw className="h-3.5 w-3.5" /> {pending ? "Restoring…" : `Restore ${title}`}
      </button>
      {message ? (
        <span role="status" className="text-[11px] text-muted-foreground">
          {message}
        </span>
      ) : null}
    </div>
  )
}
