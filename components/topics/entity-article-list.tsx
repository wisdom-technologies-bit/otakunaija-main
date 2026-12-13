"use client"

/**
 * The article list on an entity page, with "Load more".
 *
 * Server-rendered rows arrive as props; the button appends the next page. The
 * list is a plain <ul> with links, so it works before hydration and with
 * JavaScript off (the ?page= links below it still exist).
 */

import { useState, useTransition } from "react"
import Link from "next/link"
import { loadMoreEntityArticlesAction } from "@/app/actions/entity-articles"
import { formatReleaseDate } from "@/lib/format-date"

type Row = { id: number; slug: string; title: string; excerpt: string | null; publishedAt: string }

export function EntityArticleList({
  entityId,
  initialRows,
  total,
  pageSize = 12,
}: {
  entityId: number
  initialRows: Row[]
  total: number
  pageSize?: number
}) {
  const [rows, setRows] = useState<Row[]>(initialRows)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()
  const remaining = total - rows.length

  function loadMore() {
    setError(null)
    startTransition(async () => {
      const result = await loadMoreEntityArticlesAction({ entityId, offset: rows.length, pageSize })
      if (result.rows.length === 0) {
        setError("No more articles.")
        return
      }
      setRows((current) => {
        const seen = new Set(current.map((row) => row.id))
        return [...current, ...result.rows.filter((row) => !seen.has(row.id))]
      })
    })
  }

  return (
    <div>
      <ul className="mt-3 divide-y divide-border">
        {rows.map((article) => (
          <li key={article.id} className="py-3">
            <Link href={`/blog/${article.slug}`} className="font-medium hover:underline">
              {article.title}
            </Link>
            <p className="mt-0.5 text-xs text-muted-foreground">
              {formatReleaseDate(article.publishedAt)}
              {article.excerpt ? ` · ${article.excerpt.slice(0, 140)}` : ""}
            </p>
          </li>
        ))}
      </ul>
      {remaining > 0 ? (
        <div className="mt-4 flex items-center gap-3">
          <button
            type="button"
            onClick={loadMore}
            disabled={pending}
            className="rounded-md border border-border px-3 py-1.5 text-sm hover:bg-muted disabled:opacity-60"
          >
            {pending ? "Loading…" : "Load more"}
          </button>
          <span className="text-xs text-muted-foreground" aria-live="polite">
            Showing {rows.length} of {total}
          </span>
        </div>
      ) : (
        <p className="mt-3 text-xs text-muted-foreground">
          {total} article{total === 1 ? "" : "s"}
        </p>
      )}
      {error ? (
        <p className="mt-2 text-xs text-destructive" role="alert">
          {error}
        </p>
      ) : null}
    </div>
  )
}
