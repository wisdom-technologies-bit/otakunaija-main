"use client"

/**
 * Inline review comments.
 *
 * Prompt 54 Part 1.2. REPORT-53 claimed Part 6 was done; inline comments did not
 * exist. An editor selects text in the document and comments on it, the writer
 * sees the comment anchored to the same words and can reply, and the editor can
 * resolve it.
 *
 * HIGHLIGHTING uses the CSS Custom Highlight API, not DOM surgery: the comment
 * marks are painted by the browser from Ranges, so React keeps ownership of the
 * document and nothing is wrapped, moved or re-created. Where the API is missing
 * the list still works and clicking a comment scrolls the quote into view.
 *
 * Anchors are re-found by quote (lib/studio/comment-anchor.ts), so an edit above
 * the quote does not lose the comment. A quote that is gone shows as "detached"
 * with the text the editor originally selected.
 */

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react"
import { MessageSquare, Check, CornerDownRight } from "lucide-react"
import { addCommentAction, replyToCommentAction, resolveCommentAction } from "@/app/actions/submission-comments"
import { COMMENT_MAX, findQuote, normaliseQuote } from "@/lib/studio/comment-anchor"

export type CommentView = {
  id: number
  anchor: { quote: string }
  authorType: "contributor" | "admin"
  authorName: string | null
  body: string
  parentId: number | null
  resolvedAt: string | null
  createdAt: string
}

type Props = {
  submissionId: number
  role: "admin" | "contributor"
  comments: CommentView[]
  /** CSS selector for the element that holds the rendered document. */
  rootSelector: string
}

const HIGHLIGHT_NAME = "review-comment"

function formatWhen(value: string): string {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ""
  return date.toISOString().slice(0, 16).replace("T", " ")
}

/** Character offsets of every text node under the root, so a quote maps to a Range. */
function textNodesWithOffsets(root: HTMLElement): { node: Text; start: number }[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
  const out: { node: Text; start: number }[] = []
  let offset = 0
  let current = walker.nextNode()
  while (current) {
    const text = current as Text
    out.push({ node: text, start: offset })
    offset += text.data.length
    current = walker.nextNode()
  }
  return out
}

function rangeForQuote(root: HTMLElement, quote: string): Range | null {
  const nodes = textNodesWithOffsets(root)
  const full = nodes.map((entry) => entry.node.data).join("")
  const found = findQuote(full, quote)
  if (!found) return null

  const locate = (offset: number) => {
    for (let index = nodes.length - 1; index >= 0; index -= 1) {
      if (offset >= nodes[index].start) return { node: nodes[index].node, offset: offset - nodes[index].start }
    }
    return null
  }
  const start = locate(found.from)
  const end = locate(found.to)
  if (!start || !end) return null
  const range = document.createRange()
  range.setStart(start.node, Math.min(start.offset, start.node.data.length))
  range.setEnd(end.node, Math.min(end.offset, end.node.data.length))
  return range
}

export function CommentsPanel({ submissionId, role, comments, rootSelector }: Props) {
  const [threads, setThreads] = useState<CommentView[]>(comments)
  const [pendingSelection, setPendingSelection] = useState<{ quote: string; top: number } | null>(null)
  const [draft, setDraft] = useState("")
  const [replyTo, setReplyTo] = useState<number | null>(null)
  const [replyDraft, setReplyDraft] = useState("")
  const [error, setError] = useState<string | null>(null)
  const [detached, setDetached] = useState<Set<number>>(new Set())
  const [pending, startTransition] = useTransition()
  const rootRef = useRef<HTMLElement | null>(null)
  const rangesRef = useRef<Map<number, Range>>(new Map())

  useEffect(() => {
    setThreads(comments)
  }, [comments])

  const roots = useMemo(() => threads.filter((comment) => comment.parentId === null), [threads])
  const repliesFor = useCallback(
    (id: number) => threads.filter((comment) => comment.parentId === id),
    [threads],
  )

  /** Paint the highlights and remember the ranges so a click can scroll to one. */
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(rootSelector)
    rootRef.current = root
    if (!root) return

    const ranges = new Map<number, Range>()
    const lost = new Set<number>()
    for (const comment of roots) {
      if (comment.resolvedAt) continue
      const range = rangeForQuote(root, comment.anchor.quote)
      if (range) ranges.set(comment.id, range)
      else lost.add(comment.id)
    }
    rangesRef.current = ranges
    setDetached(lost)

    const api = (globalThis as unknown as { CSS?: { highlights?: Map<string, unknown>; Highlight?: new (ranges: Range[]) => unknown } })
      .CSS
    if (api?.highlights && typeof api.Highlight === "function") {
      api.highlights.set(HIGHLIGHT_NAME, new api.Highlight([...ranges.values()]))
    }
    return () => {
      if (api?.highlights) api.highlights.delete(HIGHLIGHT_NAME)
    }
  }, [roots, rootSelector, threads])

  /** Selection inside the document offers one action: comment on it. */
  useEffect(() => {
    if (role !== "admin") return
    const root = document.querySelector<HTMLElement>(rootSelector)
    if (!root) return

    const onSelectionEnd = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed) {
        setPendingSelection(null)
        return
      }
      const range = selection.getRangeAt(0)
      if (!root.contains(range.commonAncestorContainer)) return
      // Never anchor to code or an infobox: those are not prose an editor edits.
      const host = (range.commonAncestorContainer.nodeType === 1
        ? (range.commonAncestorContainer as HTMLElement)
        : (range.commonAncestorContainer.parentElement as HTMLElement | null))?.closest("pre, code, aside")
      if (host) {
        setPendingSelection(null)
        return
      }
      const quote = normaliseQuote(selection.toString())
      if (quote.length < 3) {
        setPendingSelection(null)
        return
      }
      const rect = range.getBoundingClientRect()
      setPendingSelection({ quote: quote.slice(0, 400), top: rect.top + window.scrollY - 44 })
    }

    root.addEventListener("mouseup", onSelectionEnd)
    root.addEventListener("touchend", onSelectionEnd)
    return () => {
      root.removeEventListener("mouseup", onSelectionEnd)
      root.removeEventListener("touchend", onSelectionEnd)
    }
  }, [role, rootSelector])

  function submitComment() {
    if (!pendingSelection) return
    const quote = pendingSelection.quote
    const body = draft
    startTransition(async () => {
      const result = await addCommentAction({ submissionId, body, quote })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setError(null)
      setDraft("")
      setPendingSelection(null)
      window.getSelection()?.removeAllRanges()
      // Optimistic row, replaced on the next server render.
      setThreads((current) => [
        ...current,
        {
          id: result.id,
          anchor: { quote },
          authorType: role,
          authorName: null,
          body,
          parentId: null,
          resolvedAt: null,
          createdAt: new Date().toISOString(),
        },
      ])
    })
  }

  function submitReply(parentId: number) {
    const body = replyDraft
    startTransition(async () => {
      const result = await replyToCommentAction({ submissionId, parentId, body })
      if (!result.ok) {
        setError(result.error)
        return
      }
      setError(null)
      setReplyDraft("")
      setReplyTo(null)
      setThreads((current) => [
        ...current,
        {
          id: result.id,
          anchor: { quote: "" },
          authorType: role,
          authorName: null,
          body,
          parentId,
          resolvedAt: null,
          createdAt: new Date().toISOString(),
        },
      ])
    })
  }

  function resolve(commentId: number, resolved: boolean) {
    startTransition(async () => {
      const result = await resolveCommentAction({ submissionId, commentId, resolved })
      if (!result.ok) {
        setError("That could not be changed.")
        return
      }
      setThreads((current) =>
        current.map((comment) =>
          comment.id === commentId
            ? { ...comment, resolvedAt: resolved ? new Date().toISOString() : null }
            : comment,
        ),
      )
    })
  }

  function scrollTo(commentId: number) {
    const range = rangesRef.current.get(commentId)
    if (!range) return
    const rect = range.getBoundingClientRect()
    window.scrollTo({ top: rect.top + window.scrollY - 120, behavior: "smooth" })
  }

  const open = roots.filter((comment) => !comment.resolvedAt)

  return (
    <section aria-labelledby="comments-heading" className="rounded-xl border border-border bg-card p-4">
      <h2 id="comments-heading" className="flex items-center gap-2 font-display text-sm font-semibold">
        <MessageSquare className="h-4 w-4 text-primary" aria-hidden="true" />
        Comments ({open.length} open)
      </h2>

      {role === "admin" ? (
        <p className="mt-1 text-xs text-muted-foreground">
          Select text in the article to comment on it. Comments follow the words when the writer edits above them.
        </p>
      ) : (
        <p className="mt-1 text-xs text-muted-foreground">An editor&rsquo;s comments on your draft. You can reply here.</p>
      )}

      {pendingSelection ? (
        <div
          className="fixed left-1/2 z-40 w-[min(26rem,calc(100vw-2rem))] -translate-x-1/2 rounded-xl border border-border bg-background p-3 shadow-lg"
          style={{ top: Math.max(8, pendingSelection.top) }}
        >
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">Commenting on</p>
          <p className="mt-0.5 line-clamp-2 text-xs italic text-foreground/80">&ldquo;{pendingSelection.quote}&rdquo;</p>
          <textarea
            value={draft}
            onChange={(event) => setDraft(event.target.value.slice(0, COMMENT_MAX))}
            rows={3}
            maxLength={COMMENT_MAX}
            autoFocus
            placeholder="What needs to change?"
            className="mt-2 w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
          />
          <div className="mt-2 flex items-center justify-between gap-2">
            <span className="text-[11px] text-muted-foreground">{draft.length}/{COMMENT_MAX}</span>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => {
                  setPendingSelection(null)
                  setDraft("")
                }}
                className="rounded-md border border-border px-2.5 py-1 text-xs"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={submitComment}
                disabled={pending || draft.trim().length === 0}
                className="rounded-md bg-primary px-2.5 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                {pending ? "Saving…" : "Comment"}
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}

      {roots.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">No comments yet.</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {roots.map((comment) => {
            const isDetached = detached.has(comment.id)
            const resolved = Boolean(comment.resolvedAt)
            return (
              <li
                key={comment.id}
                className={`rounded-lg border p-3 ${resolved ? "border-border/50 opacity-70" : "border-border"}`}
                data-comment-id={comment.id}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-[11px] font-medium uppercase tracking-wide text-muted-foreground">
                      {comment.authorType === "admin" ? "Editor" : "Writer"} · {formatWhen(comment.createdAt)}
                      {resolved ? " · resolved" : ""}
                    </p>
                    {comment.anchor.quote ? (
                      <button
                        type="button"
                        onClick={() => scrollTo(comment.id)}
                        className="mt-1 block max-w-full truncate text-left text-xs italic text-foreground/70 underline-offset-2 hover:underline"
                        title={isDetached ? "The text this comment was about is no longer in the article" : "Jump to the text"}
                      >
                        &ldquo;{comment.anchor.quote}&rdquo;
                      </button>
                    ) : null}
                    {isDetached && !resolved ? (
                      <p className="mt-0.5 text-[11px] text-amber-600 dark:text-amber-400">
                        Detached: that text is no longer in the article.
                      </p>
                    ) : null}
                  </div>
                  {role === "admin" ? (
                    <button
                      type="button"
                      onClick={() => resolve(comment.id, !resolved)}
                      className="shrink-0 rounded border border-border px-2 py-0.5 text-[11px] hover:bg-muted"
                      aria-label={resolved ? "Reopen this comment" : "Resolve this comment"}
                    >
                      <Check className="inline h-3 w-3" aria-hidden="true" /> {resolved ? "Reopen" : "Resolve"}
                    </button>
                  ) : null}
                </div>

                <p className="mt-1.5 whitespace-pre-wrap break-words text-sm">{comment.body}</p>

                {repliesFor(comment.id).length > 0 ? (
                  <ul className="mt-2 space-y-1.5 border-l-2 border-border pl-3">
                    {repliesFor(comment.id).map((reply) => (
                      <li key={reply.id}>
                        <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
                          {reply.authorType === "admin" ? "Editor" : "Writer"} · {formatWhen(reply.createdAt)}
                        </p>
                        <p className="whitespace-pre-wrap break-words text-sm">{reply.body}</p>
                      </li>
                    ))}
                  </ul>
                ) : null}

                {replyTo === comment.id ? (
                  <div className="mt-2">
                    <textarea
                      value={replyDraft}
                      onChange={(event) => setReplyDraft(event.target.value.slice(0, COMMENT_MAX))}
                      rows={2}
                      maxLength={COMMENT_MAX}
                      placeholder="Reply…"
                      className="w-full rounded-lg border border-border bg-background px-2 py-1.5 text-sm"
                    />
                    <div className="mt-1.5 flex justify-end gap-2">
                      <button type="button" onClick={() => setReplyTo(null)} className="rounded-md border border-border px-2 py-0.5 text-xs">
                        Cancel
                      </button>
                      <button
                        type="button"
                        onClick={() => submitReply(comment.id)}
                        disabled={pending || replyDraft.trim().length === 0}
                        className="rounded-md bg-primary px-2 py-0.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
                      >
                        Reply
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setReplyTo(comment.id)
                      setReplyDraft("")
                    }}
                    className="mt-2 inline-flex items-center gap-1 text-xs text-primary hover:underline"
                  >
                    <CornerDownRight className="h-3 w-3" aria-hidden="true" /> Reply
                  </button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
