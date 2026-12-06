"use client"

import { useActionState, useState } from "react"
import { useFormStatus } from "react-dom"
import { Loader2 } from "lucide-react"
import {
  approveSubmissionAction,
  rejectSubmissionAction,
  requestChangesAction,
  unpublishSubmissionAction,
  type AdminActionState,
} from "@/app/actions/admin-contributors"
import { REJECTION_REASONS } from "@/lib/contributors/constants"
import type { SubmissionRow } from "@/lib/contributors/repo"
import { cn } from "@/lib/utils"

const initial: AdminActionState = { ok: false, message: "" }

function Submit({ label, variant = "primary" }: { label: string; variant?: "primary" | "outline" | "danger" }) {
  const { pending } = useFormStatus()
  return (
    <button
      type="submit"
      disabled={pending}
      className={cn(
        "inline-flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold disabled:opacity-60",
        variant === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90",
        variant === "outline" && "border border-border hover:bg-background",
        variant === "danger" && "bg-destructive text-destructive-foreground hover:bg-destructive/90",
      )}
    >
      {pending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : null}
      {label}
    </button>
  )
}

function Message({ state }: { state: AdminActionState }) {
  if (!state.message) return null
  return (
    <p
      role="status"
      className={cn(
        "mt-2 rounded-md px-2.5 py-1.5 text-xs",
        state.ok
          ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
          : "border border-destructive/40 bg-destructive/10 text-destructive",
      )}
    >
      {state.message}
    </p>
  )
}

export function SubmissionReviewActions({
  submission,
  categories,
  canReview,
}: {
  submission: SubmissionRow
  categories: readonly string[]
  canReview: boolean
}) {
  const [approveState, approve] = useActionState(approveSubmissionAction, initial)
  const [changesState, requestChanges] = useActionState(requestChangesAction, initial)
  const [rejectState, reject] = useActionState(rejectSubmissionAction, initial)
  const [tab, setTab] = useState<"approve" | "changes" | "reject">("approve")

  return (
    <section className="rounded-xl border border-border bg-card p-4">
      <div className="flex flex-wrap gap-2">
        {(["approve", "changes", "reject"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setTab(value)}
            className={cn(
              "rounded-md px-3 py-1.5 text-xs font-semibold",
              tab === value ? "bg-primary/10 text-primary" : "text-foreground/70 hover:bg-background",
            )}
          >
            {value === "approve" ? "Approve & publish" : value === "changes" ? "Request changes" : "Reject"}
          </button>
        ))}
      </div>

      {tab === "approve" ? (
        <form action={approve} className="mt-4 space-y-3">
          <input type="hidden" name="id" value={submission.id} />
          <div>
            <label htmlFor="title" className="block text-xs font-medium text-foreground/70">
              Title
            </label>
            <input
              id="title"
              name="title"
              defaultValue={submission.title}
              className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
            />
          </div>
          <div>
            <label htmlFor="excerpt" className="block text-xs font-medium text-foreground/70">
              Excerpt
            </label>
            <textarea
              id="excerpt"
              name="excerpt"
              rows={2}
              defaultValue={submission.excerpt ?? ""}
              className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label htmlFor="category" className="block text-xs font-medium text-foreground/70">
                Category
              </label>
              <select
                id="category"
                name="category"
                defaultValue={submission.category ?? ""}
                className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
              >
                {categories.map((category) => (
                  <option key={category} value={category}>
                    {category}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="tags" className="block text-xs font-medium text-foreground/70">
                Tags (comma separated)
              </label>
              <input
                id="tags"
                name="tags"
                defaultValue={(submission.tags ?? []).join(", ")}
                className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
              />
            </div>
          </div>
          <div>
            <label htmlFor="contentMd" className="block text-xs font-medium text-foreground/70">
              Body (small edits only; every change is recorded)
            </label>
            <textarea
              id="contentMd"
              name="contentMd"
              rows={10}
              defaultValue={submission.content_md}
              className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 font-mono text-xs"
            />
          </div>
          <div>
            <label htmlFor="editorNote" className="block text-xs font-medium text-foreground/70">
              Editor note (internal)
            </label>
            <input
              id="editorNote"
              name="editorNote"
              defaultValue={submission.editor_note ?? ""}
              className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
            />
          </div>
          <Submit label={submission.post_id ? "Approve & update the live post" : "Approve & publish"} />
          <Message state={approveState} />
        </form>
      ) : null}

      {tab === "changes" ? (
        <form action={requestChanges} className="mt-4 space-y-3">
          <input type="hidden" name="id" value={submission.id} />
          <div>
            <label htmlFor="note" className="block text-xs font-medium text-foreground/70">
              What needs to change (sent to the contributor)
            </label>
            <textarea
              id="note"
              name="note"
              rows={4}
              required
              minLength={10}
              className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
            />
          </div>
          <Submit label="Request changes" variant="outline" />
          <Message state={changesState} />
        </form>
      ) : null}

      {tab === "reject" ? (
        <form action={reject} className="mt-4 space-y-3">
          <input type="hidden" name="id" value={submission.id} />
          <div>
            <label htmlFor="reason" className="block text-xs font-medium text-foreground/70">
              Reason
            </label>
            <select
              id="reason"
              name="reason"
              required
              className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
            >
              <option value="">Choose a reason</option>
              {REJECTION_REASONS.map((reason) => (
                <option key={reason} value={reason}>
                  {reason}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="detail" className="block text-xs font-medium text-foreground/70">
              One sentence of detail (sent to the contributor)
            </label>
            <textarea
              id="detail"
              name="detail"
              rows={3}
              className="mt-1 w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
            />
          </div>
          <Submit label="Reject" variant="danger" />
          <Message state={rejectState} />
        </form>
      ) : null}

      {!canReview ? (
        <p className="mt-3 text-xs text-muted-foreground">
          This submission is not waiting for review, so the review actions are closed.
        </p>
      ) : null}

      {submission.status === "approved" && submission.post_id ? (
        <form action={unpublishSubmissionAction} className="mt-4 border-t border-border pt-4">
          <input type="hidden" name="id" value={submission.id} />
          <p className="text-xs text-muted-foreground">
            Unpublish removes the post from the site using the same delete path the Posts screen uses. The submission
            is kept, so it can be published again.
          </p>
          <div className="mt-2">
            <Submit label="Unpublish live post" variant="danger" />
          </div>
        </form>
      ) : null}
    </section>
  )
}
