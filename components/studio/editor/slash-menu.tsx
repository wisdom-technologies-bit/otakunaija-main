"use client"

/**
 * The "/" block palette.
 *
 * Typing "/" at the start of an empty block opens this. It is a real combobox:
 * the input owns the query, arrow keys move the active option, Enter inserts,
 * Escape closes, and every option is a button so touch works without a keyboard.
 *
 * On a phone it is a bottom sheet, because a floating panel near the caret ends
 * up under the keyboard.
 */

import { useEffect, useMemo, useRef, useState } from "react"
import {
  AlertTriangle,
  AtSign,
  BookOpen,
  Clock,
  Code2,
  Columns2,
  EyeOff,
  Heading2,
  Image as ImageIcon,
  Info,
  Lightbulb,
  List,
  ListOrdered,
  Minus,
  Pilcrow,
  Quote,
  Sparkles,
  Table2,
  SlidersHorizontal,
  Languages,
  Video,
  type LucideIcon,
} from "lucide-react"
import { filterBlocks, type BlockAction, type BlockDefinition } from "@/lib/studio/blocks"

const ICONS: Record<string, LucideIcon> = {
  pilcrow: Pilcrow,
  heading: Heading2,
  list: List,
  listOrdered: ListOrdered,
  quote: Quote,
  info: Info,
  alert: AlertTriangle,
  bulb: Lightbulb,
  eyeOff: EyeOff,
  image: ImageIcon,
  table: Table2,
  video: Video,
  book: BookOpen,
  minus: Minus,
  code: Code2,
  clock: Clock,
  columns: Columns2,
  sliders: SlidersHorizontal,
  languages: Languages,
  at: AtSign,
}

const GROUP_LABEL: Record<BlockDefinition["group"], string> = {
  text: "Text",
  list: "List",
  media: "Media",
  advanced: "Advanced",
}

export function SlashMenu({
  anchor,
  onPick,
  onClose,
}: {
  /** Caret position in viewport coordinates, or null to centre on a phone. */
  anchor: { top: number; left: number } | null
  onPick: (action: BlockAction) => void
  onClose: () => void
}) {
  const [query, setQuery] = useState("")
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listRef = useRef<HTMLUListElement | null>(null)

  const results = useMemo(() => filterBlocks(query), [query])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    setActive(0)
  }, [query])

  // Keep the active option visible when arrowing past the fold.
  useEffect(() => {
    const node = listRef.current?.querySelector<HTMLElement>(`[data-index="${active}"]`)
    node?.scrollIntoView({ block: "nearest" })
  }, [active])

  function pick(block: BlockDefinition | undefined) {
    if (!block || !block.available) return
    onPick(block.action)
  }

  // Desktop: sit near the caret but never off-screen. Phone: bottom sheet.
  const style =
    anchor && typeof window !== "undefined" && window.innerWidth >= 640
      ? {
          top: Math.min(Math.max(anchor.top + 8, 72), Math.max(72, window.innerHeight - 380)),
          left: Math.min(Math.max(anchor.left, 16), Math.max(16, window.innerWidth - 340)),
        }
      : undefined

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end justify-center bg-black/20 sm:block sm:bg-transparent"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose()
      }}
      role="presentation"
    >
      <div
        className="w-full max-w-md rounded-t-2xl border border-border bg-popover text-popover-foreground shadow-xl sm:absolute sm:w-80 sm:rounded-xl"
        style={style}
        role="dialog"
        aria-modal="false"
        aria-label="Insert a block"
      >
        <div className="flex items-center gap-2 border-b border-border px-3 py-2">
          <span className="text-sm font-semibold text-muted-foreground">/</span>
          <input
            ref={inputRef}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            role="combobox"
            aria-expanded="true"
            aria-controls="slash-list"
            aria-autocomplete="list"
            aria-activedescendant={results[active] ? `slash-opt-${results[active].id}` : undefined}
            aria-label="Search blocks"
            placeholder="Search blocks…"
            className="w-full border-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault()
                setActive((current) => (results.length ? (current + 1) % results.length : 0))
              } else if (event.key === "ArrowUp") {
                event.preventDefault()
                setActive((current) => (results.length ? (current - 1 + results.length) % results.length : 0))
              } else if (event.key === "Enter") {
                event.preventDefault()
                pick(results[active])
              } else if (event.key === "Escape") {
                event.preventDefault()
                onClose()
              }
            }}
          />
          <kbd className="hidden rounded border border-border px-1 text-[10px] text-muted-foreground sm:block">esc</kbd>
        </div>

        <ul ref={listRef} id="slash-list" role="listbox" aria-label="Blocks" className="max-h-72 overflow-y-auto p-1">
          {results.length === 0 ? (
            <li className="px-2 py-3 text-sm text-muted-foreground">No block matches “{query}”.</li>
          ) : (
            results.map((block, index) => {
              const Icon = ICONS[block.icon] ?? Pilcrow
              return (
                <li key={block.id} role="option" id={`slash-opt-${block.id}`} aria-selected={index === active} data-index={index}>
                  <button
                    type="button"
                    disabled={!block.available}
                    onMouseDown={(event) => event.preventDefault()}
                    onMouseEnter={() => setActive(index)}
                    onClick={() => pick(block)}
                    className={`flex w-full items-center gap-2.5 rounded-md px-2 py-2 text-left text-sm ${
                      index === active ? "bg-muted" : ""
                    } ${block.available ? "" : "cursor-not-allowed opacity-50"}`}
                  >
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-medium">{block.label}</span>
                      <span className="block truncate text-[11px] text-muted-foreground">{block.description}</span>
                    </span>
                    <span className="shrink-0 text-[10px] uppercase tracking-wide text-muted-foreground">
                      {GROUP_LABEL[block.group]}
                    </span>
                  </button>
                </li>
              )
            })
          )}
        </ul>

        <p className="border-t border-border px-3 py-1.5 text-[11px] text-muted-foreground">
          ↑↓ to move · Enter to insert · Esc to close
        </p>
      </div>
    </div>
  )
}
