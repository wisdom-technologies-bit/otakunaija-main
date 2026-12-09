"use client"

import { useActionState, useState } from "react"
import { addRedirectAction, type RedirectActionResult } from "@/app/actions/studio-admin"

/**
 * Add a redirect by hand.
 *
 * Two ways to name the destination: pick an article (the common case) or type
 * a slug. Picking an article is the default because a typed slug that no post
 * uses is the most common mistake, and the server refuses it anyway.
 */
export function RedirectForm({ posts }: { posts: { id: number; slug: string; title: string }[] }) {
  const [state, formAction, pending] = useActionState<RedirectActionResult | null, FormData>(
    addRedirectAction,
    null,
  )
  const [mode, setMode] = useState<"pick" | "slug">("pick")

  return (
    <section className="mt-6 rounded-xl border border-border bg-card/40 p-4">
      <h2 className="text-sm font-semibold">Add a redirect</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        The old address must not loop, must not point at another redirect, and must land on a post that exists.
      </p>
      <form action={formAction} className="mt-3 grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium">Old address</span>
          <div className="mt-1 flex items-center gap-1">
            <span className="text-xs text-muted-foreground">/blog/</span>
            <input
              name="fromSlug"
              required
              maxLength={120}
              placeholder="old-slug"
              className="w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs"
            />
          </div>
        </label>

        <div>
          <span className="text-xs font-medium">Points at</span>
          <div className="mt-1 flex gap-1 text-xs">
            <button
              type="button"
              onClick={() => setMode("pick")}
              aria-pressed={mode === "pick"}
              className={`studio-tap rounded px-2 py-1 ${mode === "pick" ? "bg-muted font-medium" : "text-muted-foreground"}`}
            >
              An article
            </button>
            <button
              type="button"
              onClick={() => setMode("slug")}
              aria-pressed={mode === "slug"}
              className={`studio-tap rounded px-2 py-1 ${mode === "slug" ? "bg-muted font-medium" : "text-muted-foreground"}`}
            >
              A slug
            </button>
          </div>
          {mode === "pick" ? (
            <label className="mt-1 block">
              <span className="sr-only">Target article</span>
              <select
                name="postId"
                required
                className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
              >
                <option value="">Choose an article…</option>
                {posts.map((post) => (
                  <option key={post.id} value={post.id}>
                    {post.title} (/{post.slug})
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <label className="mt-1 block">
              <span className="sr-only">Target slug</span>
              <input
                name="toSlug"
                placeholder="live-slug"
                className="w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs"
              />
            </label>
          )}
        </div>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={pending}
            className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {pending ? "Adding…" : "Add redirect"}
          </button>
          {state ? (
            <p
              role="status"
              className={`mt-2 text-sm ${state.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}
            >
              {state.message}
            </p>
          ) : null}
        </div>
      </form>
    </section>
  )
}
