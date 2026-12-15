import type { ReactNode } from "react"
import { CALLOUT_LABELS, type CalloutKind } from "@/lib/markdown/callouts"

/**
 * The box a `:::kind` marker becomes. Server component: no JavaScript reaches
 * the reader, which is the whole reason the marker exists instead of an
 * interactive studio block.
 */
const TONES: Record<CalloutKind, string> = {
  note: "border-border bg-muted/40",
  update: "border-sky-500/40 bg-sky-500/5",
  warning: "border-amber-500/50 bg-amber-500/10",
  correction: "border-rose-500/50 bg-rose-500/10",
}

export function ArticleCallout({
  kind,
  title,
  children,
}: {
  kind: CalloutKind
  title?: string
  children: ReactNode
}) {
  return (
    <aside data-callout={kind} className={`my-6 rounded-xl border px-4 py-3 ${TONES[kind]}`}>
      <p className="mb-1 text-xs font-semibold uppercase tracking-wide">{title?.trim() || CALLOUT_LABELS[kind]}</p>
      <div className="space-y-3 text-sm leading-relaxed [&>p]:my-0">{children}</div>
    </aside>
  )
}
