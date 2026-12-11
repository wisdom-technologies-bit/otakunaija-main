import type { ReactNode } from "react"

/**
 * Collapsed content. Native <details> on purpose: it is keyboard accessible,
 * works without JavaScript and costs 0 bytes of reader JS.
 *
 * `data-spoiler` is the hook for the nesting styles in app/globals.css: a
 * spoiler inside a spoiler is indented and quieter, so a reader who has opened
 * the outer one can still tell the two summaries apart.
 */
export function SpoilerReveal({ label, children }: { label: string; children: ReactNode }) {
  return (
    <details data-spoiler="" className="my-6 rounded-xl border border-border bg-card/60 px-4 py-3">
      <summary className="cursor-pointer select-none text-sm font-semibold">
        Spoiler: {label}
        <span className="ml-2 text-xs font-normal text-muted-foreground">tap to reveal</span>
      </summary>
      <div className="mt-3">{children}</div>
    </details>
  )
}
