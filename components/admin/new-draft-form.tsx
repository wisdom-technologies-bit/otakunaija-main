"use client"

import { useRouter } from "next/navigation"
import { useState, useTransition } from "react"
import { createAdminDraftAction } from "@/app/actions/schedule"

/** Starts an admin draft and opens it in the existing editor. */
export function NewDraftForm() {
  const router = useRouter()
  const [title, setTitle] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  function create() {
    setError(null)
    startTransition(async () => {
      const result = await createAdminDraftAction({ title })
      if (!result.ok) {
        setError(result.error)
        return
      }
      router.push(`/admin/submissions/${result.id}`)
    })
  }

  return (
    <div className="rounded-xl border border-border p-4">
      <label className="block text-xs font-semibold text-muted-foreground" htmlFor="draft-title">
        Start a new article
      </label>
      <div className="mt-2 flex flex-wrap gap-2">
        <input
          id="draft-title"
          value={title}
          onChange={(event) => setTitle(event.target.value.slice(0, 200))}
          placeholder="Working title"
          className="min-w-[14rem] flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
        />
        <button
          type="button"
          onClick={create}
          disabled={pending || !title.trim()}
          className="rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-60"
        >
          {pending ? "Creating…" : "Create draft"}
        </button>
      </div>
      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
