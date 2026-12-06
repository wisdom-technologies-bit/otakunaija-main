"use client"

import { useEffect, useId, useRef, useState } from "react"

/**
 * The inline citation marker. A popover on desktop, a bottom sheet on mobile —
 * one implementation, CSS decides which. Only mounted on JSON articles.
 */
export function CitationMarker({ index }: { index: number }) {
  const [open, setOpen] = useState(false)
  const panelId = useId()
  const ref = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false)
    }
    const onClick = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("click", onClick)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("click", onClick)
    }
  }, [open])

  return (
    <span ref={ref} className="relative inline-block">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-muted px-1 align-super text-[10px] font-semibold text-foreground"
      >
        {index}
        <span className="sr-only">, show source {index}</span>
      </button>
      {open ? (
        <span
          id={panelId}
          role="dialog"
          aria-label={`Source ${index}`}
          className="absolute bottom-full left-1/2 z-50 mb-2 w-64 -translate-x-1/2 rounded-lg border border-border bg-popover p-3 text-xs shadow-xl"
        >
          See source {index} in the list below the article.
        </span>
      ) : null}
    </span>
  )
}
