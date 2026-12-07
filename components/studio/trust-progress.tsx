import Link from "next/link"
import { TRUST_RULES } from "@/lib/studio/constants"

/**
 * Trust-level progress derived from the same rules the limits use.
 * "2 more approved articles to reach Proven" — never a fake percentage.
 */
export function TrustProgress({ level, approvedCount }: { level: number; approvedCount: number }) {
  const rule = TRUST_RULES.find((entry) => entry.level === level) ?? TRUST_RULES[0]
  const next = TRUST_RULES.find((entry) => entry.level === rule.level + 1)

  if (!next || rule.approvedToNext == null) {
    return (
      <div className="studio-card p-4">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Trust level</p>
        <p className="mt-1 font-display text-lg font-bold">{rule.label}</p>
        <p className="mt-1 text-xs text-muted-foreground">
          You are at the highest level. Highest submission limits, same review for every article.
        </p>
      </div>
    )
  }

  const needed = rule.approvedToNext
  const done = Math.min(approvedCount, needed)
  const remaining = Math.max(0, needed - done)
  const percent = Math.round((done / needed) * 100)

  return (
    <div className="studio-card p-4">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Trust level</p>
        <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
          {rule.label}
        </span>
      </div>
      <p className="mt-1 text-sm">
        {remaining === 0 ? (
          <span className="font-semibold">Level up on the next review.</span>
        ) : (
          <>
            <span className="font-display text-lg font-bold">{remaining}</span>{" "}
            more approved {remaining === 1 ? "article" : "articles"} to reach {next.label}
          </>
        )}
      </p>
      <div
        className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={needed}
        aria-valuenow={done}
        aria-label={`${done} of ${needed} approved articles towards ${next.label}`}
      >
        <div className="h-full rounded-full bg-primary" style={{ width: `${percent}%` }} />
      </div>
      <p className="mt-2 text-[11px] text-muted-foreground">
        {done} of {needed} approved at this level ·{" "}
        <Link href="/contributor/help" className="underline underline-offset-2">
          how levels work
        </Link>
      </p>
    </div>
  )
}
