import type { Metadata } from "next"
import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import { handbookAvailable, listHandbookFeedback, listAllHandbookPages } from "@/lib/contributors/handbook"

export const metadata: Metadata = { title: "Handbook feedback" }
export const dynamic = "force-dynamic"

/** Every "Was this helpful?" answer, grouped by page. Admin only. */
export default async function HandbookFeedbackPage() {
  await requireAdminSession()
  if (!(await handbookAvailable())) {
    return (
      <main className="p-6">
        <h1 className="font-display text-xl font-semibold">Handbook feedback</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          This screen needs a database update. Run <code>docs/sql/reader-54.sql</code> and reload.
        </p>
      </main>
    )
  }

  const [summaries, pages] = await Promise.all([listHandbookFeedback(), listAllHandbookPages()])
  const titles = new Map(pages.map((page) => [page.slug, page.title]))

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <Link href="/admin/studio/handbook" className="text-xs font-semibold uppercase tracking-wider text-primary hover:underline">
        ← Handbook
      </Link>
      <h1 className="mt-2 font-display text-xl font-semibold">Handbook feedback</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Answers to &ldquo;Was this helpful?&rdquo;. Notes are plain text and capped at 500 characters.
      </p>

      {summaries.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">No answers yet.</p>
      ) : (
        <ul className="mt-6 space-y-4">
          {summaries.map((summary) => (
            <li key={summary.pageSlug} className="rounded-xl border border-border p-4">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <h2 className="font-display text-sm font-semibold">
                  {titles.get(summary.pageSlug) ?? summary.pageSlug}
                </h2>
                <p className="text-xs text-muted-foreground tabular-nums">
                  {summary.yes} yes · {summary.no} not really
                </p>
              </div>
              {summary.notes.length > 0 ? (
                <ul className="mt-2 space-y-1.5 text-sm">
                  {summary.notes.map((note, index) => (
                    <li key={`${summary.pageSlug}-${index}`} className="rounded-md bg-muted/40 px-3 py-2">
                      <span className="mr-2 text-[11px] uppercase tracking-wide text-muted-foreground">
                        {note.helpful ? "Helpful" : "Not really"}
                      </span>
                      {note.note}
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2 text-xs text-muted-foreground">No notes, only votes.</p>
              )}
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
