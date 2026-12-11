"use client"

/**
 * The admin-only fields that the classic post editor has today, kept in the
 * studio so switching the default editor loses nothing:
 *
 *   slug · author · read time · featured · trending · tags · delete · view
 *
 * They live in the Document panel because that is where an editor looks for
 * "everything about this post that is not the words".
 */

import { useEffect, useState } from "react"
import Link from "next/link"
import { ExternalLink, Trash2 } from "lucide-react"
import { TagInput } from "./tag-input"
import type { StudioEditorMeta } from "./studio-editor"
import { deletePostAction } from "@/app/actions/admin"

export function AdminMetaPanel({
  postId,
  meta,
  onChange,
  tagSuggestions,
  slugNotice,
}: {
  postId: number | null
  meta: StudioEditorMeta
  onChange: (next: StudioEditorMeta) => void
  tagSuggestions: string[]
  slugNotice?: string | null
}) {
  const [confirmDelete, setConfirmDelete] = useState(false)

  // A brand new post has no id until the first save; its slug is generated from
  // the title server-side, so the field starts empty and says so.
  const [slugDraft, setSlugDraft] = useState(meta.slug ?? "")
  useEffect(() => {
    setSlugDraft(meta.slug ?? "")
  }, [meta.slug])

  /**
   * Live slug availability (prompt 54, Part 1.5).
   *
   * Debounced, and it reports the three things an editor actually needs: taken
   * by a live article, shadowing an existing redirect, or a reserved word. A
   * failed request says nothing rather than claiming the slug is free.
   */
  const [slugCheck, setSlugCheck] = useState<{ status: string; message: string } | null>(null)
  useEffect(() => {
    const value = slugDraft.trim()
    if (!value) {
      setSlugCheck(null)
      return
    }
    const controller = new AbortController()
    const timer = window.setTimeout(async () => {
      try {
        const response = await fetch(
          `/api/studio/slug-check?slug=${encodeURIComponent(value)}&postId=${postId ?? 0}`,
          { signal: controller.signal },
        )
        if (!response.ok) return
        const body = (await response.json()) as { status: string; message: string }
        setSlugCheck(body)
      } catch {
        // Aborted or offline: leave the previous verdict alone.
      }
    }, 400)
    return () => {
      controller.abort()
      window.clearTimeout(timer)
    }
  }, [slugDraft, postId])

  return (
    <section className="mt-4 space-y-3 rounded-xl border border-border bg-card/40 p-3">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Publishing</h3>

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium">Slug</span>
          <input
            value={slugDraft}
            onChange={(event) => {
              setSlugDraft(event.target.value)
              onChange({ ...meta, slug: event.target.value })
            }}
            placeholder={postId ? undefined : "generated from the title"}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs"
          />
          <span className="mt-0.5 block text-[11px] text-muted-foreground">
            {slugNotice ?? "/blog/<slug>. Changing a live post's slug creates a redirect."}
          </span>
          {slugCheck ? (
            <span
              className={`mt-0.5 block text-[11px] ${
                slugCheck.status === "available"
                  ? "text-emerald-600 dark:text-emerald-400"
                  : "text-amber-600 dark:text-amber-400"
              }`}
              role="status"
              data-slug-status={slugCheck.status}
            >
              {slugCheck.message}
            </span>
          ) : null}
        </label>

        <label className="block">
          <span className="text-xs font-medium">Author</span>
          <input
            value={meta.author ?? ""}
            onChange={(event) => onChange({ ...meta, author: event.target.value })}
            placeholder="OtakuNaija Team"
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </label>

        <label className="block">
          <span className="text-xs font-medium">Read time (minutes)</span>
          <input
            type="number"
            min={1}
            max={60}
            value={meta.readTime ?? ""}
            onChange={(event) => {
              const value = event.target.value === "" ? null : Number(event.target.value)
              onChange({ ...meta, readTime: value })
            }}
            placeholder="automatic"
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
          <span className="mt-0.5 block text-[11px] text-muted-foreground">Empty means calculated from the words.</span>
        </label>

        <div className="space-y-1.5 pt-5">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(meta.featured)}
              onChange={(event) => onChange({ ...meta, featured: event.target.checked })}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <span>Featured on homepage</span>
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={Boolean(meta.trending)}
              onChange={(event) => onChange({ ...meta, trending: event.target.checked })}
              className="h-4 w-4 rounded border-border accent-primary"
            />
            <span>Show in trending</span>
          </label>
        </div>
      </div>

      <TagInput
        value={meta.tags}
        onChange={(tags) => onChange({ ...meta, tags })}
        suggestions={tagSuggestions}
        max={12}
        hint="Up to 12 tags on an edited post."
      />

      <div className="flex flex-wrap items-center gap-2 border-t border-border pt-2">
        {meta.slug ? (
          <Link
            href={`/blog/${meta.slug}`}
            target="_blank"
            rel="noopener"
            className="studio-tap inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1.5 text-xs font-medium"
          >
            <ExternalLink className="h-3.5 w-3.5" aria-hidden="true" /> View on site
          </Link>
        ) : null}
        {postId ? (
          confirmDelete ? (
            <form action={deletePostAction} className="flex items-center gap-2">
              <input type="hidden" name="id" value={postId} />
              <span className="text-xs text-destructive">Delete this post permanently?</span>
              <button
                type="submit"
                className="studio-tap rounded-md bg-destructive px-2 py-1.5 text-xs font-semibold text-white"
              >
                Delete
              </button>
              <button
                type="button"
                onClick={() => setConfirmDelete(false)}
                className="studio-tap rounded-md border border-border px-2 py-1.5 text-xs"
              >
                Keep
              </button>
            </form>
          ) : (
            <button
              type="button"
              onClick={() => setConfirmDelete(true)}
              className="studio-tap ml-auto inline-flex items-center gap-1.5 rounded-md border border-destructive/40 px-2 py-1.5 text-xs font-medium text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" aria-hidden="true" /> Delete
            </button>
          )
        ) : null}
      </div>
    </section>
  )
}
