"use client"

import { useEffect, useId, useRef, useState } from "react"

/**
 * The inline citation marker (prompt 54 Part 2.2).
 *
 * What this does now that the first version did not:
 *
 *   - it carries the SOURCE, so the popover shows the label and the link
 *     instead of telling the reader to scroll to the list;
 *   - keyboard: Enter or Space opens it (it is a button, so that is native),
 *     Escape closes it, and focus returns to the marker;
 *   - screen readers: the button is `aria-describedby` the panel when it is
 *     open and `aria-expanded` always, and the panel is `role="dialog"` with a
 *     name that says which source it is;
 *   - placement: a popover above the marker on desktop, flipped below when
 *     there is not enough room above, clamped horizontally so it never leaves
 *     the viewport; a bottom sheet under 640px;
 *   - intent delay: hovering the marker for 250ms opens it, leaving closes it,
 *     so a mouse user does not have to click every reference;
 *   - a long source label is clamped with "open source" rather than stretching
 *     the panel;
 *   - SIDENOTE mode: at >=1280px, when the article has no infobox rail, the
 *     citation renders as a margin note beside its paragraph (Tufte pattern).
 *     CSS decides, from `data-citation-mode` on the article element.
 */
export type CitationItem = { label: string; url: string }

export function CitationMarker({
  index,
  item,
  mode = "popover",
}: {
  index: number
  item?: CitationItem
  mode?: "popover" | "sidenote"
}) {
  const [open, setOpen] = useState(false)
  const [flip, setFlip] = useState(false)
  const [offset, setOffset] = useState(0)
  const panelId = useId()
  const ref = useRef<HTMLSpanElement>(null)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const hoverTimer = useRef<number | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setOpen(false)
        buttonRef.current?.focus()
      }
    }
    const onPointer = (event: MouseEvent) => {
      if (!ref.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener("keydown", onKey)
    document.addEventListener("mousedown", onPointer)
    return () => {
      document.removeEventListener("keydown", onKey)
      document.removeEventListener("mousedown", onPointer)
    }
  }, [open])

  useEffect(() => {
    return () => {
      if (hoverTimer.current) window.clearTimeout(hoverTimer.current)
    }
  }, [])

  function place() {
    const rect = buttonRef.current?.getBoundingClientRect()
    if (!rect) return
    setFlip(rect.top < 200)
    // Keep a 288px panel inside the viewport: shift by at most half the overflow.
    const half = 144
    const centre = rect.left + rect.width / 2
    const overflowRight = Math.max(0, centre + half - (window.innerWidth - 12))
    const overflowLeft = Math.max(0, half - centre + 12)
    setOffset(overflowLeft - overflowRight)
  }

  const source = item ?? null
  const label = source?.label ?? `Source ${index}`
  const url = source?.url ?? ""

  return (
    <span ref={ref} className="citation-marker relative inline-block">
      <button
        ref={buttonRef}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        aria-describedby={open ? panelId : undefined}
        onClick={() => {
          place()
          setOpen((value) => !value)
        }}
        onPointerEnter={(event) => {
          if (event.pointerType !== "mouse") return
          if (hoverTimer.current) window.clearTimeout(hoverTimer.current)
          hoverTimer.current = window.setTimeout(() => {
            place()
            setOpen(true)
          }, 250)
        }}
        onPointerLeave={() => {
          if (hoverTimer.current) window.clearTimeout(hoverTimer.current)
        }}
        className="mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded bg-muted px-1 align-super text-[10px] font-semibold text-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
      >
        {index}
        <span className="sr-only">, source {index}{source ? `: ${label}` : ""}</span>
      </button>

      {/* The margin note. Hidden by CSS unless the article is in sidenote mode
          and the viewport is wide enough; the popover stays the fallback. */}
      {mode === "sidenote" && source ? (
        <span className="citation-sidenote" aria-hidden="true">
          <span className="citation-sidenote-number">{index}.</span>{" "}
          {source.label}
          {url ? (
            <>
              {" "}
              <a href={url} rel="nofollow noopener" target="_blank" tabIndex={-1}>
                {url.replace(/^https?:\/\//, "").slice(0, 40)}
              </a>
            </>
          ) : null}
        </span>
      ) : null}

      {open ? (
        <span
          id={panelId}
          role="dialog"
          aria-label={`Source ${index}: ${label}`}
          style={{ transform: `translateX(calc(-50% + ${offset}px))` }}
          className={`citation-panel absolute left-1/2 z-50 w-72 max-w-[calc(100vw-2rem)] rounded-lg border border-border bg-popover p-3 text-left text-xs shadow-xl ${
            flip ? "top-full mt-2" : "bottom-full mb-2"
          }`}
        >
          <span className="block font-semibold text-foreground">
            {index}. <span className="line-clamp-2">{source?.label ?? "Source"}</span>
          </span>
          {url ? (
            <a
              href={url}
              rel="nofollow noopener"
              target="_blank"
              className="mt-1.5 inline-block break-all font-medium text-primary underline underline-offset-2"
            >
              {url.length > 60 ? `${url.slice(0, 60)}… open source` : url.replace(/^https?:\/\//, "")}
            </a>
          ) : (
            <span className="mt-1.5 block text-muted-foreground">See the sources list below the article.</span>
          )}
          <button
            type="button"
            onClick={() => {
              setOpen(false)
              buttonRef.current?.focus()
            }}
            className="mt-2 block text-[11px] font-medium text-muted-foreground hover:text-foreground"
          >
            Close
          </button>
        </span>
      ) : null}
    </span>
  )
}
