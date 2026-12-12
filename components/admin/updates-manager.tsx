"use client"

import { useState, useTransition } from "react"
import { AlertCircle, Info, PencilLine, RefreshCw, Undo2 } from "lucide-react"
import { addPostUpdateAction } from "@/app/actions/article-feedback"

/**
 * The corrections log, appended from the admin studio.
 *
 * Prompt 54 Part 3.1. Append-only: there is no delete and no rewrite here. An
 * entry can be corrected for ten minutes (the action enforces the window); after
 * that the way to change the record is another entry, which is what a log is.
 */

export type UpdateRow = {
  id: number
  postId: number
  postTitle: string
  postSlug: string | null
  kind: string
  summary: string | null
  bodyText: string
  pinned: boolean
  createdAt: string
}

const KIND_META: Record<string, { label: string; Icon: typeof Info; hint: string }> = {
  update: { label: "Update", Icon: RefreshCw, hint: "The story moved on" },
  correction: { label: "Correction", Icon: AlertCircle, hint: "Something we published was wrong" },
  clarification: { label: "Clarification", Icon: Info, hint: "Nothing was wrong; the wording misled" },
  retraction_note: { label: "Retraction note", Icon: Undo2, hint: "The piece was withdrawn" },
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Lagos",
})

export function UpdatesManager({
  posts,
  initial,
}: {
  posts: { id: number; title: string; slug: string }[]
  initial: UpdateRow[]
}) {
  const [postId, setPostId] = useState(String(posts[0]?.id ?? ""))
  const [kind, setKind] = useState("correction")
  const [summary, setSummary] = useState("")
  const [bodyText, setBodyText] = useState("")
  const [pinned, setPinned] = useState(false)
  const [error, setError] = useState("")
  const [pending, startTransition] = useTransition()

  function submit(event: React.FormEvent) {
    event.preventDefault()
    setError("")
    startTransition(async () => {
      const result = await addPostUpdateAction({
        postId: Number(postId),
        kind,
        summary: summary || null,
        bodyText,
        pinned,
      })
      if (result.ok) {
        setSummary("")
        setBodyText("")
        setPinned(false)
        window.location.reload()
      } else {
        setError(result.error)
      }
    })
  }

  return (
    <div className="space-y-8">
      <form onSubmit={submit} className="space-y-3 rounded-xl border border-border bg-card p-4">
        <p className="text-sm font-semibold">Add an entry</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs font-medium">
            Article
            <select
              value={postId}
              onChange={(event) => setPostId(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              {posts.map((post) => (
                <option key={post.id} value={post.id}>
                  {post.title}
                </option>
              ))}
            </select>
          </label>
          <label className="text-xs font-medium">
            Kind
            <select
              value={kind}
              onChange={(event) => setKind(event.target.value)}
              className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
            >
              {Object.entries(KIND_META).map(([value, meta]) => (
                <option key={value} value={value}>
                  {meta.label} — {meta.hint}
                </option>
              ))}
            </select>
          </label>
        </div>

        <label className="block text-xs font-medium">
          One-line summary (shown in the badge and in RSS, up to 140 characters)
          <input
            value={summary}
            onChange={(event) => setSummary(event.target.value)}
            maxLength={140}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>

        <label className="block text-xs font-medium">
          The entry (plain text, blank line between paragraphs)
          <textarea
            value={bodyText}
            onChange={(event) => setBodyText(event.target.value)}
            rows={4}
            maxLength={4000}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>

        <label className="flex items-center gap-2 text-xs font-medium">
          <input type="checkbox" checked={pinned} onChange={(event) => setPinned(event.target.checked)} />
          Pin to the top of the log
        </label>

        {error ? (
          <p className="text-xs text-destructive" role="alert">
            {error}
          </p>
        ) : null}

        <button
          type="submit"
          disabled={pending || bodyText.trim().length < 3}
          className="rounded-full bg-primary px-4 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? "Saving…" : "Append to the log"}
        </button>
        <p className="text-[11px] text-muted-foreground">
          A correction, update or retraction note moves the article&apos;s &quot;Updated&quot; date. A clarification does
          not, because it changed no facts. Entries can be edited for ten minutes, then they are history.
        </p>
      </form>

      <section>
        <h2 className="font-display text-lg font-bold">Recent entries</h2>
        {initial.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nothing recorded yet.</p>
        ) : (
          <ol className="mt-3 space-y-2">
            {initial.map((row) => {
              const meta = KIND_META[row.kind] ?? KIND_META.update
              const { Icon } = meta
              return (
                <li key={row.id} className="rounded-lg border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide text-foreground">
                      <Icon aria-hidden="true" className="h-3.5 w-3.5" />
                      {meta.label}
                    </span>
                    <time dateTime={row.createdAt} className="tabular-nums">
                      {DATE_FORMAT.format(new Date(row.createdAt))}
                    </time>
                    {row.pinned ? <span className="rounded-full border border-border px-1.5">pinned</span> : null}
                    <span className="truncate">
                      ·{" "}
                      {row.postSlug ? (
                        <a className="underline underline-offset-4" href={`/blog/${row.postSlug}`}>
                          {row.postTitle}
                        </a>
                      ) : (
                        row.postTitle
                      )}
                    </span>
                  </div>
                  {row.summary ? <p className="mt-1 text-sm font-medium">{row.summary}</p> : null}
                  <p className="mt-1 whitespace-pre-wrap text-sm text-foreground/80">{row.bodyText}</p>
                </li>
              )
            })}
          </ol>
        )}
      </section>
    </div>
  )
}
