"use client"

import { useState } from "react"

/** Copy-link icon next to a heading. Appears on hover and on focus. */
export function CopyHeadingLink({ id }: { id: string }) {
  const [copied, setCopied] = useState(false)

  const copy = async () => {
    try {
      const url = `${window.location.origin}${window.location.pathname}#${id}`
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1500)
    } catch {
      window.location.hash = id
    }
  }

  return (
    <button
      type="button"
      onClick={copy}
      aria-label={copied ? "Link copied" : "Copy link to this section"}
      className="ml-2 inline-flex align-middle text-muted-foreground opacity-0 transition-opacity focus:opacity-100 group-hover:opacity-100"
    >
      <span aria-hidden="true" className="text-sm">
        {copied ? "✓" : "🔗"}
      </span>
    </button>
  )
}
