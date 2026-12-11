"use client"

import { useEffect, useState } from "react"

/**
 * The three things a reader does after finishing an article: copy the link,
 * change the type size, and print. Prompt 54 Part 2.6.
 *
 * Deliberately small: no share SDK, no tracking, no layout shift. The type size
 * is a CSS custom property on <html> that the prose styles read, so it costs one
 * class toggle and persists for the session (localStorage, key
 * `otaku:reader-scale`). The print button is a plain `window.print()` because the
 * print stylesheet is the real work (see the @media print block in globals.css).
 */

const SCALE_KEY = "otaku:reader-scale"
const SCALES = ["normal", "large", "largest"] as const
type Scale = (typeof SCALES)[number]

function applyScale(scale: Scale) {
  const root = document.documentElement
  root.dataset.readerScale = scale
}

export function ReaderTools({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false)
  const [scale, setScale] = useState<Scale>("normal")

  useEffect(() => {
    const stored = window.localStorage.getItem(SCALE_KEY)
    if (stored && (SCALES as readonly string[]).includes(stored)) {
      setScale(stored as Scale)
      applyScale(stored as Scale)
    }
  }, [])

  const cycleScale = () => {
    const next = SCALES[(SCALES.indexOf(scale) + 1) % SCALES.length]
    setScale(next)
    applyScale(next)
    try {
      window.localStorage.setItem(SCALE_KEY, next)
    } catch {
      // Private mode: the size still applies for this page view.
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  const share = async () => {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url })
        return
      } catch {
        // The reader dismissed the sheet: fall through to copying instead of
        // showing an error for an action they chose to cancel.
      }
    }
    await copy()
  }

  return (
    <div className="flex flex-wrap items-center gap-2 print:hidden">
      <button
        type="button"
        onClick={() => void share()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7" />
          <path d="M16 6l-4-4-4 4" />
          <path d="M12 2v13" />
        </svg>
        {copied ? "Link copied" : "Share"}
      </button>
      <button
        type="button"
        onClick={cycleScale}
        aria-label={`Text size: ${scale}. Click to change.`}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
      >
        <span aria-hidden="true" className="font-semibold">
          A<span className="text-[10px]">A</span>
        </span>
        Text size
      </button>
      <button
        type="button"
        onClick={() => window.print()}
        className="inline-flex items-center gap-1.5 rounded-lg border border-border px-3 py-1.5 text-xs font-medium hover:bg-muted"
      >
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M6 9V2h12v7" />
          <path d="M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2" />
          <path d="M6 14h12v8H6z" />
        </svg>
        Print
      </button>
    </div>
  )
}
