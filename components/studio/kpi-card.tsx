import { cn } from "@/lib/utils"

export type KpiDelta = { value: number | null; label: string }

/**
 * A single KPI. The delta is only shown when there is a previous period to
 * compare with; a zero-baseline is "new", not "+100%", because inventing a
 * percentage from nothing is how dashboards lie.
 */
export function KpiCard({
  label,
  value,
  hint,
  delta,
  emphasis = false,
}: {
  label: string
  value: string
  hint?: string
  delta?: KpiDelta
  emphasis?: boolean
}) {
  const direction = delta?.value == null ? "flat" : delta.value > 0 ? "up" : delta.value < 0 ? "down" : "flat"
  return (
    <div className={cn("studio-card p-4", emphasis && "border-primary/40 bg-primary/5")}>
      <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold tabular-nums">{value}</p>
      <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
        {delta ? (
          <span
            className={cn(
              "font-medium",
              direction === "up" && "text-emerald-600 dark:text-emerald-400",
              direction === "down" && "text-destructive",
              direction === "flat" && "text-muted-foreground",
            )}
          >
            {delta.value == null
              ? "no earlier data"
              : `${delta.value > 0 ? "▲" : delta.value < 0 ? "▼" : "–"} ${Math.abs(delta.value)}%`}{" "}
            <span className="text-muted-foreground">{delta.label}</span>
          </span>
        ) : null}
        {hint ? <span className="text-muted-foreground">{hint}</span> : null}
      </div>
    </div>
  )
}

/** Percent change, or null when the previous period had nothing to compare to. */
export function percentDelta(current: number, previous: number): number | null {
  if (previous <= 0) return null
  return Math.round(((current - previous) / previous) * 100)
}
