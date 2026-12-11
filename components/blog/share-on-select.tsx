"use client"

import { useEffect, useState } from "react"
import { buildShareHref } from "@/lib/studio/text-fragment"

/**
 * Select a sentence, get a link to that sentence. Prompt 54 Part 2.7.
 *
 * Mounts one listener on the article, shows a small floating button near the
 * selection, and copies a text-fragment URL. Keyboard users get the same thing
 * through the article's own "Share" button, so this is an enhancement only:
 * nothing is lost when the API is missing or the reader selects inside a
 * control (inputs, buttons, code blocks are ignored).
 */
export function ShareOnSelect({ containerId, baseUrl }: { containerId: string; baseUrl: string }) {
  const [chip, setChip] = useState<{ x: number; y: number; href: string } | null>(null)
  const [copied, setCopied] = useState(false)

  useEffect(() => {
    const container = document.getElementById(containerId)
    if (!container) return

    const onSelectionChange = () => {
      const selection = window.getSelection()
      if (!selection || selection.isCollapsed || selection.rangeCount === 0) {
        setChip(null)
        return
      }
      const range = selection.getRangeAt(0)
      if (!container.contains(range.commonAncestorContainer)) {
        setChip(null)
        return
      }
      const target = range.commonAncestorContainer
      const element = target.nodeType === Node.ELEMENT_NODE ? (target as Element) : target.parentElement
      if (element?.closest("a, button, input, textarea, code, pre, kbd")) {
        setChip(null)
        return
      }

      const text = selection.toString()
      if (text.trim().length < 12) {
        setChip(null)
        return
      }

      // Context either side of the selection, so a repeated phrase lands on the
      // right one (see lib/studio/text-fragment.ts).
      const before = range.startContainer.textContent?.slice(0, range.startOffset) ?? ""
      const after = range.endContainer.textContent?.slice(range.endOffset) ?? ""
      const href = buildShareHref(baseUrl, {
        text,
        prefix: before.slice(-60),
        suffix: after.slice(0, 60),
      })

      const rect = range.getBoundingClientRect()
      setChip({ x: rect.left + rect.width / 2, y: rect.top, href })
      setCopied(false)
    }

    // selectionchange is the main signal, but a drag that ends without one (and
    // a shift-click range) still deserves the chip, so the release and the key
    // are covered too. Cheap: the handler only reads the current selection.
    document.addEventListener("selectionchange", onSelectionChange)
    document.addEventListener("mouseup", onSelectionChange)
    document.addEventListener("keyup", onSelectionChange)
    return () => {
      document.removeEventListener("selectionchange", onSelectionChange)
      document.removeEventListener("mouseup", onSelectionChange)
      document.removeEventListener("keyup", onSelectionChange)
    }
  }, [containerId, baseUrl])

  if (!chip) return null

  return (
    <button
      type="button"
      style={{ left: chip.x, top: chip.y }}
      className="fixed z-40 -translate-x-1/2 -translate-y-[calc(100%+8px)] rounded-full bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground shadow-lg print:hidden"
      onMouseDown={(event) => event.preventDefault()}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(chip.href)
          setCopied(true)
          window.setTimeout(() => setChip(null), 1400)
        } catch {
          setChip(null)
        }
      }}
    >
      {copied ? "Link copied" : "Share this bit"}
    </button>
  )
}
