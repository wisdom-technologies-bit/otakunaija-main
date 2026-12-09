"use client"

import { useActionState, useState, useTransition } from "react"
import { importAniListAction, searchAniListAction, type EntityActionState } from "@/app/actions/entities"
import type { AniListOutcome, AniListResult } from "@/lib/entities/anilist"

/**
 * Search AniList and add the result as an entity.
 *
 * The busy message is shown as a message. A failed or throttled search never
 * looks like "no results", which is the mistake the brief calls out: an empty
 * list means AniList answered and had nothing.
 */
const KINDS = [
  { value: "anime", label: "Anime" },
  { value: "manga", label: "Manga" },
  { value: "character", label: "Character" },
  { value: "staff", label: "Person" },
  { value: "studio", label: "Studio" },
] as const

export function AniListSearch() {
  const [kind, setKind] = useState<string>("anime")
  const [query, setQuery] = useState("")
  const [outcome, setOutcome] = useState<AniListOutcome | null>(null)
  const [chosen, setChosen] = useState<AniListResult | null>(null)
  const [searching, startSearch] = useTransition()
  const [state, formAction, pending] = useActionState<EntityActionState | null, FormData>(importAniListAction, null)

  function run() {
    if (query.trim().length < 2) return
    setChosen(null)
    startSearch(async () => {
      const result = await searchAniListAction(kind, query)
      setOutcome(result)
    })
  }

  return (
    <section className="rounded-xl border border-border bg-card/40 p-4">
      <h2 className="text-sm font-semibold">Import from AniList</h2>
      <p className="mt-1 text-xs text-muted-foreground">
        The cover is copied to our own image host, the names fill in, and the summary is left for you to write.
      </p>

      <div className="mt-3 flex flex-wrap gap-2">
        <label className="block">
          <span className="sr-only">Kind</span>
          <select
            value={kind}
            onChange={(event) => setKind(event.target.value)}
            className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          >
            {KINDS.map((entry) => (
              <option key={entry.value} value={entry.value}>
                {entry.label}
              </option>
            ))}
          </select>
        </label>
        <label className="min-w-0 flex-1">
          <span className="sr-only">Search AniList</span>
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Enter") {
                event.preventDefault()
                run()
              }
            }}
            placeholder="Search by name"
            className="w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </label>
        <button
          type="button"
          onClick={run}
          disabled={searching}
          className="studio-tap rounded-md border border-border px-3 py-1.5 text-sm font-medium disabled:opacity-50"
        >
          {searching ? "Searching…" : "Search"}
        </button>
      </div>

      {outcome && !outcome.ok ? (
        <p
          role="status"
          className={`mt-3 rounded-md border px-2.5 py-2 text-sm ${
            outcome.busy
              ? "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200"
              : "border-destructive/40 bg-destructive/10 text-destructive"
          }`}
        >
          {outcome.message}
        </p>
      ) : null}

      {outcome && outcome.ok && outcome.results.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">AniList has no match for that name.</p>
      ) : null}

      {outcome && outcome.ok && outcome.results.length > 0 ? (
        <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
          {outcome.results.map((result) => (
            <li key={`${result.kind}-${result.anilistId}`} className="flex items-center gap-3 p-2.5">
              {result.coverImage ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={result.coverImage} alt="" width={40} height={56} className="h-14 w-10 rounded bg-muted object-cover" />
              ) : (
                <span className="h-14 w-10 rounded bg-muted" aria-hidden="true" />
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{result.title}</p>
                <p className="truncate text-xs text-muted-foreground">
                  {[result.format, result.year].filter(Boolean).join(" · ") || "—"}
                  {result.nativeTitle ? ` · ${result.nativeTitle}` : ""}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setChosen(result)}
                className="studio-tap rounded-md border border-border px-2 py-1 text-xs font-medium"
              >
                Choose
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {chosen ? (
        <form action={formAction} className="mt-3 rounded-lg border border-primary/40 bg-primary/5 p-3">
          <input type="hidden" name="kind" value={chosen.kind} />
          <input type="hidden" name="anilistId" value={chosen.anilistId} />
          <input type="hidden" name="payload" value={JSON.stringify(chosen)} />
          <p className="text-sm">
            Add <strong>{chosen.title}</strong> to OtakuNaija?
          </p>
          <div className="mt-2 flex items-center gap-3">
            <button
              type="submit"
              disabled={pending}
              className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground disabled:opacity-50"
            >
              {pending ? "Adding…" : "Add to OtakuNaija"}
            </button>
            <button type="button" onClick={() => setChosen(null)} className="text-xs text-muted-foreground">
              Cancel
            </button>
          </div>
        </form>
      ) : null}

      {state ? (
        <p role="status" className={`mt-3 text-sm ${state.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
          {state.message}
        </p>
      ) : null}
    </section>
  )
}
