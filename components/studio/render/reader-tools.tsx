"use client"

import { useEffect, useState } from "react"

/**
 * The reader toolbar (prompt 54 Part 2.5).
 *
 * One compact bar with every reading control: text size (S/M/L/XL), column width
 * (standard/compact/wide), theme (site, plus a sepia reading theme for the
 * article body only), reveal all spoilers, copy link, share and print.
 *
 * NO LAYOUT SHIFT. The saved preferences are applied by a tiny inline script
 * that runs before paint (see ReaderPreferencesScript below), which sets data
 * attributes on <html>. This component only renders the buttons and their
 * current state, so a reader with a saved XL size never sees the page reflow.
 *
 * Everything is stored in localStorage inside try/catch: private mode throws on
 * write, and a reader who blocks storage still gets the controls for the visit.
 */

export type ReaderScale = "s" | "m" | "l" | "xl"
export type ReaderWidth = "standard" | "compact" | "wide"
export type ReaderTheme = "site" | "sepia"

const KEYS = {
  scale: "otaku:reader-scale",
  width: "otaku:reader-width",
  theme: "otaku:reader-theme",
} as const

const SCALES: ReaderScale[] = ["s", "m", "l", "xl"]
const WIDTHS: ReaderWidth[] = ["compact", "standard", "wide"]

function read<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const value = window.localStorage.getItem(key)
    if (value && (allowed as readonly string[]).includes(value)) return value as T
  } catch {
    // Storage blocked: the default is the right answer.
  }
  return fallback
}

function write(key: string, value: string) {
  try {
    window.localStorage.setItem(key, value)
  } catch {
    // The choice still applies for this page view.
  }
}

export function ReaderTools({ url, title }: { url: string; title: string }) {
  const [copied, setCopied] = useState(false)
  const [scale, setScale] = useState<ReaderScale>("m")
  const [width, setWidth] = useState<ReaderWidth>("standard")
  const [theme, setTheme] = useState<ReaderTheme>("site")
  const [spoilersOpen, setSpoilersOpen] = useState(false)

  useEffect(() => {
    setScale(read(KEYS.scale, SCALES, "m"))
    setWidth(read(KEYS.width, WIDTHS, "standard"))
    setTheme(read(KEYS.theme, ["site", "sepia"] as const, "site"))
  }, [])

  const root = typeof document !== "undefined" ? document.documentElement : null

  function applyScale(next: ReaderScale) {
    setScale(next)
    write(KEYS.scale, next)
    if (root) root.dataset.readerScale = next
  }

  function applyWidth(next: ReaderWidth) {
    setWidth(next)
    write(KEYS.width, next)
    if (root) root.dataset.readerWidth = next
  }

  function applyTheme(next: ReaderTheme) {
    setTheme(next)
    write(KEYS.theme, next)
    if (root) root.dataset.readerTheme = next
  }

  function toggleSpoilers() {
    const next = !spoilersOpen
    setSpoilersOpen(next)
    for (const details of document.querySelectorAll<HTMLDetailsElement>("details[data-spoiler]")) {
      details.open = next
    }
  }

  async function copy() {
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      setCopied(false)
    }
  }

  async function share() {
    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title, url })
        return
      } catch {
        // The reader dismissed the sheet; fall through to copying.
      }
    }
    await copy()
  }

  const button =
    "inline-flex items-center gap-1.5 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-muted focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
  const group = "inline-flex items-center gap-0.5 rounded-lg border border-border p-0.5"
  const chip = (active: boolean) =>
    `rounded-md px-1.5 py-1 text-[11px] font-semibold ${active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`

  return (
    <div className="mt-6 flex flex-wrap items-center gap-2 print:hidden" role="toolbar" aria-label="Reading tools">
      <div className={group} role="group" aria-label="Text size">
        {SCALES.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => applyScale(value)}
            aria-pressed={scale === value}
            aria-label={`Text size ${value.toUpperCase()}`}
            className={chip(scale === value)}
          >
            {value.toUpperCase()}
          </button>
        ))}
      </div>

      <div className={group} role="group" aria-label="Column width">
        {WIDTHS.map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => applyWidth(value)}
            aria-pressed={width === value}
            aria-label={`${value} column`}
            className={chip(width === value)}
          >
            {value === "compact" ? "Narrow" : value === "standard" ? "Normal" : "Wide"}
          </button>
        ))}
      </div>

      <div className={group} role="group" aria-label="Reading theme">
        <button
          type="button"
          onClick={() => applyTheme(theme === "sepia" ? "site" : "sepia")}
          aria-pressed={theme === "sepia"}
          className={chip(theme === "sepia")}
        >
          Sepia
        </button>
      </div>

      <button type="button" onClick={toggleSpoilers} aria-pressed={spoilersOpen} className={button}>
        {spoilersOpen ? "Hide spoilers" : "Reveal all spoilers"}
      </button>

      <button type="button" onClick={() => void share()} className={button}>
        {copied ? "Link copied" : "Share"}
      </button>

      <button type="button" onClick={() => void copy()} className={button} aria-label="Copy link to this article">
        Copy link
      </button>

      <button type="button" onClick={() => window.print()} className={button}>
        Print
      </button>
    </div>
  )
}

/**
 * Applies the saved preferences BEFORE paint.
 *
 * Inlined in the article page's <head> through a <script> with the values
 * hard-coded from the same keys. Without this, a reader who chose XL sees the
 * standard size for one frame and then a reflow, which is exactly the layout
 * shift the brief forbids.
 */
export const READER_PREFERENCES_SCRIPT = `(function(){try{
var d=document.documentElement;
var s=localStorage.getItem("${KEYS.scale}");if(s)d.dataset.readerScale=s;
var w=localStorage.getItem("${KEYS.width}");if(w)d.dataset.readerWidth=w;
var t=localStorage.getItem("${KEYS.theme}");if(t)d.dataset.readerTheme=t;
}catch(e){}})();`
