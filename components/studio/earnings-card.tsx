import { Wallet } from "lucide-react"
import { EARNINGS_POOL_PERCENT } from "@/lib/studio/constants"

/**
 * How earnings will work, in words. No amounts, no estimates, no currency:
 * Phase 2 has not defined the numbers and inventing one would be a lie.
 */
export function EarningsCard() {
  return (
    <div className="studio-card p-4">
      <div className="flex items-center gap-2">
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-primary/10 text-primary">
          <Wallet className="h-4 w-4" aria-hidden="true" />
        </span>
        <div>
          <p className="font-display text-sm font-semibold">How earnings will work</p>
          <p className="text-[11px] uppercase tracking-wider text-muted-foreground">Not active yet</p>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-foreground/80">
        Contributors share {EARNINGS_POOL_PERCENT}% of the article ad revenue their published work earns. The pool is
        split between writers by verified unique views on their articles, counted by the same qualified-view rules the
        dashboard shows. Nothing is paid today: the payout rate, the minimum payout and the hold period are set in Phase
        2 and will be published before any money moves.
      </p>
    </div>
  )
}
