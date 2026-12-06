import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowRight, FileText, Plus } from "lucide-react"
import { ContributorChrome } from "@/components/contributors/contributor-chrome"
import { getContributor } from "@/lib/contributors/session"
import { getSubmissionCounts, listSubmissionsForContributor, type SubmissionStatus } from "@/lib/contributors/repo"
import { getContributorDisqualifiedReasons, getContributorViewStats } from "@/lib/contributors/stats"
import { SUBMISSION_LIMITS, TRUST_LEVEL_LABELS, type TrustLevel } from "@/lib/contributors/constants"
import { formatDate } from "@/lib/posts"

export const metadata: Metadata = {
  title: "Your dashboard",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

const STATUS_LABEL: Record<SubmissionStatus, string> = {
  draft: "Draft",
  submitted: "Waiting for review",
  changes_requested: "Changes requested",
  approved: "Published",
  rejected: "Not accepted",
  withdrawn: "Withdrawn",
  unpublished: "Unpublished by an editor",
}

const STATUS_STYLE: Record<SubmissionStatus, string> = {
  draft: "bg-muted text-foreground/70",
  submitted: "bg-primary/15 text-primary",
  changes_requested: "bg-orange-500/15 text-orange-600 dark:text-orange-400",
  approved: "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400",
  rejected: "bg-destructive/15 text-destructive",
  withdrawn: "bg-muted text-foreground/60",
  unpublished: "bg-muted text-foreground/60",
}

const REASON_LABEL: Record<string, string> = {
  bot: "automated or crawler traffic",
  own: "your own visits",
  no_interaction: "no scroll or tap",
  short_dwell: "less than ten seconds visible",
  rate_limited: "too many requests from one connection",
  duplicate: "repeat visits the same day",
  unknown: "other",
}

export default async function ContributorDashboardPage() {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join")

  const [submissions, counts, stats, reasons] = await Promise.all([
    listSubmissionsForContributor(contributor.id),
    getSubmissionCounts(contributor.id),
    getContributorViewStats(contributor.id),
    getContributorDisqualifiedReasons(contributor.id),
  ])

  const trust = (contributor.trust_level as TrustLevel) ?? 0
  const limits = SUBMISSION_LIMITS[trust]
  const waitingLeft = Math.max(0, limits.waiting - counts.waiting)
  const canSubmit = waitingLeft > 0 && counts.day < limits.perDay && counts.week < limits.perWeek

  const totalQualified30 = stats.reduce((sum, row) => sum + row.qualified30, 0)
  const totalRaw30 = stats.reduce((sum, row) => sum + row.raw30, 0)

  return (
    <ContributorChrome contributor={contributor} active="/contributor">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold md:text-3xl">Hello, {contributor.display_name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {TRUST_LEVEL_LABELS[trust]} contributor · {waitingLeft} of {limits.waiting} review slots free
          </p>
        </div>
        <Link
          href="/contributor/new"
          className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
        >
          <Plus className="h-4 w-4" /> New article
        </Link>
      </div>

      {!canSubmit ? (
        <p className="mt-4 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm text-orange-700 dark:text-orange-300">
          You have reached your submission limit for now ({limits.waiting} waiting, {limits.perDay} per day,{" "}
          {limits.perWeek} per week). Finish or withdraw one to free a slot.
        </p>
      ) : null}

      <section className="mt-8">
        <h2 className="font-display text-lg font-semibold">Your articles</h2>
        {submissions.length === 0 ? (
          <div className="mt-3 rounded-xl border border-border bg-card p-8 text-center">
            <FileText className="mx-auto h-6 w-6 text-muted-foreground" aria-hidden="true" />
            <p className="mt-3 text-sm text-foreground/75">Nothing yet. Your first draft starts here.</p>
            <Link
              href="/contributor/new"
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              Write your first article <ArrowRight className="h-4 w-4" />
            </Link>
          </div>
        ) : (
          <ul className="mt-3 divide-y divide-border rounded-xl border border-border bg-card">
            {submissions.map((submission) => (
              <li key={submission.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/contributor/submissions/${submission.id}`}
                    className="line-clamp-1 text-sm font-semibold hover:text-primary"
                  >
                    {submission.title || "Untitled draft"}
                  </Link>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {submission.word_count} words · updated {formatDate(submission.updated_at)}
                    {submission.post_id ? " · edit of a published article" : ""}
                  </p>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wider ${STATUS_STYLE[submission.status]}`}
                >
                  {STATUS_LABEL[submission.status]}
                </span>
                <Link
                  href={`/contributor/submissions/${submission.id}`}
                  className="text-xs font-medium text-primary underline underline-offset-2"
                >
                  Open
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="mt-10">
        <h2 className="font-display text-lg font-semibold">Views</h2>
        <p className="mt-1 text-sm leading-relaxed text-foreground/75">
          Last 30 days: <strong>{totalQualified30.toLocaleString()}</strong> verified unique views out of{" "}
          <strong>{totalRaw30.toLocaleString()}</strong> recorded visits.
        </p>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          The two numbers differ because a visit only counts as verified when a real browser keeps the page visible
          for at least ten seconds and scrolls or taps, and when it is not a bot, not you, and not the same visitor
          again that day. We record every visit, and verify the ones that pass. Earnings are not shown here: the pool
          opens in Phase 2 and depends on real ad revenue, so no amount is promised.
        </p>

        {stats.length === 0 ? (
          <p className="mt-4 rounded-xl border border-border bg-card p-6 text-sm text-foreground/70">
            View numbers appear once one of your articles is published.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto rounded-xl border border-border bg-card">
            <table className="w-full min-w-[36rem] text-left text-sm">
              <thead className="border-b border-border text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Article</th>
                  <th className="px-4 py-3 font-medium">7 days</th>
                  <th className="px-4 py-3 font-medium">30 days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {stats.map((row) => (
                  <tr key={row.postId}>
                    <td className="px-4 py-3">
                      <Link href={`/blog/${row.slug}`} className="font-medium hover:text-primary">
                        {row.title}
                      </Link>
                    </td>
                    <td className="px-4 py-3 text-foreground/75">
                      {row.qualified7.toLocaleString()} verified / {row.raw7.toLocaleString()} raw
                    </td>
                    <td className="px-4 py-3 text-foreground/75">
                      {row.qualified30.toLocaleString()} verified / {row.raw30.toLocaleString()} raw
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {reasons.length > 0 ? (
          <details className="mt-4 rounded-xl border border-border bg-card p-4 text-sm">
            <summary className="cursor-pointer font-medium text-foreground/80">
              Why some visits did not count
            </summary>
            <ul className="mt-3 space-y-1.5 text-xs text-muted-foreground">
              {reasons.map((reason) => (
                <li key={reason.reason}>
                  {REASON_LABEL[reason.reason] ?? reason.reason}: {reason.count.toLocaleString()}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </section>
    </ContributorChrome>
  )
}
