import Link from "next/link"
import { AlertTriangle, Info, XCircle } from "lucide-react"
import type { AttentionItem } from "@/lib/studio/queries"

const TONE = {
  danger: { icon: XCircle, className: "border-destructive/40 bg-destructive/10 text-destructive" },
  warn: { icon: AlertTriangle, className: "border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-300" },
  info: { icon: Info, className: "border-primary/40 bg-primary/10 text-primary" },
} as const

/** "Needs your attention": rendered only when there is something to say. */
export function AttentionStrip({ items }: { items: AttentionItem[] }) {
  if (items.length === 0) return null
  return (
    <section aria-labelledby="attention-heading" className="mb-6">
      <h2 id="attention-heading" className="mb-2 font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">
        Needs your attention
      </h2>
      <ul className="grid gap-2">
        {items.map((item) => {
          const tone = TONE[item.tone]
          const Icon = tone.icon
          return (
            <li key={item.id} className={`flex items-start gap-3 rounded-xl border px-3 py-2.5 ${tone.className}`}>
              <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-foreground">{item.title}</p>
                <p className="text-xs text-muted-foreground">{item.body}</p>
              </div>
              <Link
                href={item.href}
                className="studio-tap shrink-0 self-center rounded-md border border-current/30 px-2.5 py-1 text-xs font-semibold text-foreground hover:bg-background/40"
              >
                {item.action}
              </Link>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
