"use client"

import { useCallback, useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import type { Editor } from "@tiptap/react"
import { importAniListResultAction, searchAniListAction, suggestEntityAction } from "@/app/actions/entities"
import { ENTITY_TYPES, ENTITY_TYPE_LABELS, type EntityType } from "@/lib/entities/types"

/**
 * The @ and [[ picker.
 *
 * Deliberately hand-rolled rather than pulling in a suggestion plugin: the
 * trigger, the anchoring, the keyboard handling and the mobile sheet are all
 * things this editor needs to control, and the surface is small.
 *
 * Rules it keeps:
 *  - local search first, 150 ms debounce, against OUR entities;
 *  - when nothing local matches, "Search AniList" (admin) or "Suggest new"
 *    (contributor), and an AniList failure says "busy" instead of "no results";
 *  - ARIA combobox semantics, arrows/enter/escape/tab, and touch operable;
 *  - inserting keeps the caret after the mention.
 */

type LocalEntity = {
  id: number
  type: EntityType
  name: string
  nativeName: string | null
  summary: string | null
  imageUrl: string | null
  status: string
  year: number | null
}

export type MentionRange = { from: number; to: number; query: string; top: number; left: number }

export function EntityMentionPicker({
  editor,
  range,
  role,
  onClose,
}: {
  editor: Editor | null
  range: MentionRange
  role: "admin" | "contributor"
  onClose: () => void
}) {
  const [results, setResults] = useState<LocalEntity[] | null>(null)
  const [active, setActive] = useState(0)
  const [mode, setMode] = useState<"local" | "anilist" | "suggest">("local")
  const [anilist, setAnilist] = useState<{ busy?: boolean; message?: string; items: { anilistId: number; kind: string; title: string; year: number | null; coverImage: string | null }[] } | null>(null)
  const [note, setNote] = useState("")
  const [pending, setPending] = useState(false)
  const timer = useRef<number | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)

  const insert = useCallback(
    (entityId: number, label: string) => {
      if (!editor) return
      editor
        .chain()
        .focus()
        .deleteRange({ from: range.from, to: range.to })
        .insertContent([
          { type: "entityMention", attrs: { entityId, label } },
          { type: "text", text: " " },
        ])
        .run()
      onClose()
    },
    [editor, range, onClose],
  )

  // Debounced local search.
  useEffect(() => {
    if (mode !== "local") return
    if (timer.current) window.clearTimeout(timer.current)
    timer.current = window.setTimeout(async () => {
      try {
        const response = await fetch(`/api/entities/search?q=${encodeURIComponent(range.query)}&limit=12`, {
          cache: "no-store",
        })
        if (!response.ok) throw new Error("failed")
        const body = (await response.json()) as { entities?: LocalEntity[] }
        setResults(body.entities ?? [])
        setActive(0)
      } catch {
        setResults([])
      }
    }, 150)
    return () => {
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [range.query, mode])

  const choose = useCallback(
    (entity: LocalEntity) => insert(entity.id, entity.name),
    [insert],
  )

  // Keyboard, captured while the picker is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault()
        onClose()
        return
      }
      if (mode !== "local" || !results || results.length === 0) return
      if (event.key === "ArrowDown") {
        event.preventDefault()
        setActive((current) => (current + 1) % results.length)
      } else if (event.key === "ArrowUp") {
        event.preventDefault()
        setActive((current) => (current - 1 + results.length) % results.length)
      } else if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault()
        choose(results[active])
      }
    }
    document.addEventListener("keydown", onKeyDown, true)
    return () => document.removeEventListener("keydown", onKeyDown, true)
  }, [results, active, choose, onClose, mode])

  useEffect(() => {
    const node = listRef.current?.children[active] as HTMLElement | undefined
    node?.scrollIntoView({ block: "nearest" })
  }, [active])

  async function runAniList() {
    setPending(true)
    setAnilist(null)
    const kind = "anime"
    const outcome = await searchAniListAction(kind, range.query)
    setPending(false)
    if (!outcome.ok) {
      setAnilist({ busy: outcome.busy, message: outcome.message, items: [] })
      return
    }
    setAnilist({
      items: outcome.results.map((item) => ({
        anilistId: item.anilistId,
        kind: item.kind,
        title: item.title,
        year: item.year,
        coverImage: item.coverImage,
      })),
    })
  }

  async function addAniList(item: { anilistId: number; kind: string; title: string }) {
    setPending(true)
    const payload = { anilistId: item.anilistId, kind: item.kind, title: item.title }
    const result = await importAniListResultAction(payload)
    setPending(false)
    if (result.ok && result.id) insert(result.id, result.name ?? item.title)
    else if (result.id) insert(result.id, item.title)
    else setAnilist({ items: anilist?.items ?? [], message: result.message })
  }

  async function submitSuggestion() {
    if (!editor) return
    setPending(true)
    const outcome = await suggestEntityAction({ type: "anime", name: range.query || note, note })
    setPending(false)
    if (outcome.ok && outcome.id) insert(outcome.id, range.query || note)
  }

  const isMobile = typeof window !== "undefined" && window.innerWidth < 640
  const style: React.CSSProperties = isMobile
    ? {}
    : { position: "fixed", top: Math.min(range.top + 22, window.innerHeight - 340), left: Math.min(range.left, window.innerWidth - 340) }

  const panel = (
    <div
      className={
        isMobile
          ? "fixed inset-x-0 bottom-0 z-50 max-h-[60vh] overflow-y-auto rounded-t-2xl border-t border-border bg-popover p-3 shadow-xl"
          : "z-50 w-80 overflow-hidden rounded-lg border border-border bg-popover shadow-xl"
      }
      style={style}
      role="dialog"
      aria-label="Insert an entity mention"
    >
      <div role="combobox" aria-expanded="true" aria-haspopup="listbox" aria-owns="entity-mention-list">
        <p className="px-1 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">
          {mode === "anilist" ? "AniList" : mode === "suggest" ? "Suggest a new entity" : "Entities"}
        </p>

        {mode === "local" ? (
          <>
            {results === null ? <p className="px-1 py-2 text-sm text-muted-foreground">Searching…</p> : null}
            {results && results.length === 0 ? (
              <div className="px-1 py-2 text-sm">
                <p className="text-muted-foreground">Nothing in OtakuNaija yet.</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {role === "admin" ? (
                    <button type="button" onClick={() => { setMode("anilist"); void runAniList() }} className="rounded-md border border-border px-2 py-1 text-xs font-medium">
                      Search AniList
                    </button>
                  ) : null}
                  <button type="button" onClick={() => setMode("suggest")} className="rounded-md border border-border px-2 py-1 text-xs font-medium">
                    Suggest new
                  </button>
                </div>
              </div>
            ) : null}
            {results && results.length > 0 ? (
              <ul id="entity-mention-list" role="listbox" ref={listRef} className="max-h-64 overflow-y-auto">
                {results.map((entity, index) => (
                  <li
                    key={entity.id}
                    role="option"
                    aria-selected={index === active}
                    className={`flex cursor-pointer items-center gap-2 px-2 py-1.5 text-sm ${index === active ? "bg-muted" : ""}`}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => choose(entity)}
                  >
                    {entity.imageUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={entity.imageUrl} alt="" width={28} height={36} className="h-9 w-7 rounded bg-muted object-cover" />
                    ) : (
                      <span className="h-9 w-7 rounded bg-muted" aria-hidden="true" />
                    )}
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{entity.name}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {ENTITY_TYPE_LABELS[entity.type]}
                        {entity.year ? ` · ${entity.year}` : ""}
                        {entity.status === "pending" ? " · pending" : ""}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className="mt-1 flex items-center justify-between border-t border-border px-1 pt-1.5 text-[11px] text-muted-foreground">
              <span>↑↓ to move, Enter to insert, Esc to close</span>
              <button type="button" onClick={() => setMode("suggest")} className="underline">
                Suggest new
              </button>
            </div>
          </>
        ) : null}

        {mode === "anilist" ? (
          <div className="px-1 py-1">
            {pending ? <p className="text-sm text-muted-foreground">Searching AniList…</p> : null}
            {anilist?.message ? (
              <p className={`text-sm ${anilist.busy ? "text-amber-600 dark:text-amber-400" : "text-destructive"}`}>{anilist.message}</p>
            ) : null}
            {anilist && anilist.items.length === 0 && !pending && !anilist.message ? (
              <p className="text-sm text-muted-foreground">AniList has no match for that name.</p>
            ) : null}
            <ul className="max-h-64 overflow-y-auto">
              {(anilist?.items ?? []).map((item) => (
                <li key={`${item.kind}-${item.anilistId}`} className="flex items-center gap-2 py-1.5 text-sm">
                  <span className="min-w-0 flex-1 truncate">
                    {item.title}
                    {item.year ? <span className="text-muted-foreground"> · {item.year}</span> : null}
                  </span>
                  <button type="button" onClick={() => void addAniList(item)} className="rounded border border-border px-2 py-0.5 text-xs">
                    Add
                  </button>
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setMode("local")} className="mt-1 text-xs text-muted-foreground underline">
              Back
            </button>
          </div>
        ) : null}

        {mode === "suggest" ? (
          <div className="px-1 py-1">
            <p className="text-xs text-muted-foreground">
              An editor will review this. You can use it in your draft while it waits; it shows as plain text until it is
              approved.
            </p>
            <label className="mt-2 block">
              <span className="text-xs font-medium">Name</span>
              <input
                value={note || range.query}
                onChange={(event) => setNote(event.target.value)}
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1 text-sm"
              />
            </label>
            <div className="mt-2 flex gap-2">
              <button
                type="button"
                disabled={pending}
                onClick={() => void submitSuggestion()}
                className="rounded-md bg-primary px-2 py-1 text-xs font-semibold text-primary-foreground disabled:opacity-50"
              >
                {pending ? "Sending…" : "Send suggestion"}
              </button>
              <button type="button" onClick={() => setMode("local")} className="text-xs text-muted-foreground underline">
                Back
              </button>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">{ENTITY_TYPES.length} types are supported; this sends an anime.</p>
          </div>
        ) : null}
      </div>
    </div>
  )

  // Rendered into <body>: the editor shell carries a transform, which makes a
  // `fixed` child position itself against that box instead of the viewport, and
  // the phone sheet ended up 600px above the bottom of the screen.
  if (typeof document === "undefined") return null
  return createPortal(panel, document.body)
}
