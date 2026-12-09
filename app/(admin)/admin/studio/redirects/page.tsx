import type { Metadata } from "next"
import { requireAdminSession } from "@/lib/contributors/session"
import { listRedirectRows } from "@/lib/studio/slug-redirects"
import { listPostChoices } from "@/lib/admin-queries"
import { RedirectForm } from "@/components/admin/redirect-form"
import { deleteRedirectAction } from "@/app/actions/studio-admin"

export const metadata: Metadata = { title: "Redirects" }
export const dynamic = "force-dynamic"

/**
 * Every slug that moved, and the ones an editor adds by hand.
 *
 * A rename records a redirect automatically (lib/studio/slug-redirects.ts), but
 * an import, a migration or a hand-written URL can still leave a dead link, so
 * this screen also lets an editor add one. It refuses loops, chains and targets
 * that do not exist, and it warns when a published post now sits at the old
 * slug (the post wins, so the redirect would never fire).
 */
export default async function RedirectsPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireAdminSession()
  const { q } = await searchParams
  const query = (q ?? "").trim()

  const [rows, posts] = await Promise.all([listRedirectRows({ query }), listPostChoices(200)])

  if (rows === null) {
    return (
      <main className="p-6">
        <h1 className="font-display text-xl font-semibold">Redirects</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          This screen needs a database update. Run <code>docs/sql/studio-52.sql</code> and reload. Renames keep
          working in the meantime; they are just not recorded.
        </p>
      </main>
    )
  }

  const shadowed = rows.filter((row) => row.shadowsLivePost)
  const broken = rows.filter((row) => row.targetMissing)

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <h1 className="font-display text-xl font-semibold">Redirects</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Old addresses that still land on a live article. A rename adds one automatically.
      </p>

      {shadowed.length > 0 ? (
        <div className="mt-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200">
          <p className="font-semibold">
            {shadowed.length} redirect{shadowed.length === 1 ? "" : "s"} shadow a live article.
          </p>
          <p className="mt-1">
            A published post now uses the old slug, so the post is served and the redirect never fires. Delete the
            redirect, or change the post&apos;s slug, so there is only one address per article.
          </p>
          <ul className="mt-2 space-y-0.5 font-mono text-xs">
            {shadowed.map((row) => (
              <li key={row.fromSlug}>/{row.fromSlug}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {broken.length > 0 ? (
        <div className="mt-3 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
          <p className="font-semibold">{broken.length} redirect target{broken.length === 1 ? "" : "s"} no longer exist.</p>
          <p className="mt-1">Those redirects land on a 404. Point them at a live post or delete them.</p>
        </div>
      ) : null}

      <form method="get" className="mt-5 flex gap-2" role="search">
        <label className="flex-1">
          <span className="sr-only">Search redirects</span>
          <input
            name="q"
            defaultValue={query}
            placeholder="Search by old slug, new slug or article title"
            className="w-full rounded-md border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
        <button type="submit" className="studio-tap rounded-md border border-border px-3 py-2 text-sm font-medium">
          Search
        </button>
      </form>

      <RedirectForm posts={posts} />

      <section className="mt-6">
        <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
          {rows.length} redirect{rows.length === 1 ? "" : "s"}
        </h2>
        {rows.length === 0 ? (
          <p className="mt-2 text-sm text-muted-foreground">Nothing to show. Rename an article to create one.</p>
        ) : (
          <ul className="mt-2 divide-y divide-border rounded-lg border border-border">
            {rows.map((row) => (
              <li key={row.fromSlug} className="flex flex-wrap items-center gap-2 p-3 text-sm">
                <div className="min-w-0 flex-1">
                  <p className="font-mono text-xs">
                    /{row.fromSlug} <span aria-hidden="true">→</span>{" "}
                    <span className="text-primary">/blog/{row.toSlug}</span>
                  </p>
                  <p className="mt-0.5 truncate text-xs text-muted-foreground">
                    {row.targetMissing ? (
                      <span className="text-destructive">Target article is gone</span>
                    ) : (
                      row.targetTitle
                    )}
                    {row.shadowsLivePost ? <span className="text-amber-600 dark:text-amber-400"> · shadowed by a live post</span> : null}
                  </p>
                </div>
                <form action={deleteRedirectAction}>
                  <input type="hidden" name="fromSlug" value={row.fromSlug} />
                  <button
                    type="submit"
                    className="studio-tap rounded-md border border-destructive/40 px-2 py-1 text-xs font-medium text-destructive"
                  >
                    Delete
                  </button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  )
}
