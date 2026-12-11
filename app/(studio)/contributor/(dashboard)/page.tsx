import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowRight, Clock, FileText, Inbox, PenLine } from "lucide-react"
import { AttentionStrip } from "@/components/studio/attention-strip"
import { BroadcastBanner } from "@/components/studio/broadcast-banner"
import { OnboardingTour } from "@/components/studio/onboarding-tour"
import { liveBroadcasts } from "@/lib/contributors/broadcasts"
import { ActivityFeed } from "@/components/studio/activity-feed"
import { EarningsCard } from "@/components/studio/earnings-card"
import { KpiCard, percentDelta } from "@/components/studio/kpi-card"
import { TrustProgress } from "@/components/studio/trust-progress"
import { ViewsChart } from "@/components/studio/views-chart"
import { getContributor } from "@/lib/contributors/session"
import {
  CONTRIBUTOR_TERMS_VERSION,
  SUBMISSION_LIMITS,
  TRUST_LEVEL_LABELS,
  type TrustLevel,
} from "@/lib/contributors/constants"
import { getSubmissionCounts } from "@/lib/contributors/repo"
import {
  getAttentionItems,
  getOverview,
  medianReviewSeconds,
} from "@/lib/studio/queries"
import { REVIEW_EXPECTATION_FALLBACK_DAYS, OVERVIEW_CHART_DAYS } from "@/lib/studio/constants"

export const metadata: Metadata = {
  title: "Overview",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

function formatDays(seconds: number): string {
  const days = seconds / 86_400
  if (days < 1) return "less than a day"
  if (days < 2) return "about a day"
  return `about ${Math.round(days)} days`
}

export default async function StudioOverviewPage() {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor")

  const trust = (contributor.trust_level as TrustLevel) ?? 0
  const limits = SUBMISSION_LIMITS[trust]

  const [overview, counts, attention, broadcasts] = await Promise.all([
    getOverview(contributor.id),
    getSubmissionCounts(contributor.id),
    getAttentionItems(
      contributor.id,
      {
        terms_version: contributor.terms_version,
        bio: contributor.bio,
        avatar_url: contributor.avatar_url,
        airtm_email: contributor.airtm_email,
      },
      CONTRIBUTOR_TERMS_VERSION,
    ),
    liveBroadcasts(2),
  ])

  const median = medianReviewSeconds(overview.reviewSeconds)
  const waitingLeft = Math.max(0, limits.waiting - counts.waiting)
  const canSubmit = waitingLeft > 0 && counts.day < limits.perDay && counts.week < limits.perWeek

  const published = overview.publishedPosts
  const inReview = overview.counts.submitted ?? 0
  const drafts = overview.counts.draft ?? 0
  const changes = overview.counts.changes_requested ?? 0

  return (
    <div className="space-y-6">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight md:text-3xl">
          Hello, {contributor.display_name}
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          {TRUST_LEVEL_LABELS[trust]} contributor · {waitingLeft} of {limits.waiting} review{" "}
          {limits.waiting === 1 ? "slot" : "slots"} free
          {changes > 0 ? ` · ${changes} awaiting your changes` : ""}
        </p>
      </header>

      <OnboardingTour show={!contributor.onboarded_at} />
      <BroadcastBanner broadcasts={broadcasts} />
      <AttentionStrip items={attention} />

      {!canSubmit ? (
        <p className="rounded-xl border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm text-orange-700 dark:text-orange-300">
          You have reached your submission limit for now ({limits.waiting} waiting, {limits.perDay} per day,{" "}
          {limits.perWeek} per week). Finish or withdraw one to free a slot.
        </p>
      ) : null}

      <section aria-labelledby="kpi-heading">
        <h2 id="kpi-heading" className="sr-only">
          Your numbers
        </h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <KpiCard label="Published" value={String(published)} hint="live articles" />
          <KpiCard label="In review" value={String(inReview)} hint="waiting on an editor" />
          <KpiCard label="Drafts" value={String(drafts)} hint="not submitted yet" />
          <KpiCard
            label="Verified views · 7 days"
            value={overview.windows.qualified7.toLocaleString()}
            delta={{
              value: percentDelta(overview.windows.qualified7, overview.windows.qualifiedPrev7),
              label: "vs previous 7 days",
            }}
            emphasis
          />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <KpiCard
            label="Verified views · 30 days"
            value={overview.windows.qualified30.toLocaleString()}
            delta={{
              value: percentDelta(overview.windows.qualified30, overview.windows.qualifiedPrev30),
              label: "vs previous 30 days",
            }}
            hint={`${overview.windows.raw30.toLocaleString()} recorded visits`}
          />
          <KpiCard
            label="Review time"
            value={median == null ? `${REVIEW_EXPECTATION_FALLBACK_DAYS} days` : formatDays(median)}
            hint={
              median == null
                ? "our published expectation (fewer than 5 reviews to measure yet)"
                : `median of your last ${overview.reviewSeconds.length} decisions`
            }
          />
        </div>
      </section>

      <ViewsChart series={overview.series} days={OVERVIEW_CHART_DAYS} />

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
        <section aria-labelledby="top-articles-heading">
          <div className="mb-2 flex items-baseline justify-between gap-2">
            <h2 id="top-articles-heading" className="font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">
              Top articles · 30 days
            </h2>
            <Link href="/contributor/articles" className="text-xs font-medium text-primary hover:underline">
              All articles
            </Link>
          </div>
          {overview.top.length === 0 ? (
            <div className="studio-card px-4 py-8 text-center">
              <Inbox className="mx-auto h-5 w-5 text-muted-foreground" aria-hidden="true" />
              <p className="mt-2 text-sm text-muted-foreground">
                No published articles yet, so there are no views to show.
              </p>
              <Link
                href="/contributor/new"
                className="studio-tap mt-3 inline-flex items-center gap-1.5 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
              >
                <PenLine className="h-4 w-4" aria-hidden="true" /> Write your first article
              </Link>
            </div>
          ) : (
            <ol className="studio-card divide-y divide-border">
              {overview.top.map((article, index) => (
                <li key={article.id} className="flex items-center gap-3 px-4 py-3">
                  <span className="w-4 shrink-0 text-xs font-semibold tabular-nums text-muted-foreground">{index + 1}</span>
                  <div className="min-w-0 flex-1">
                    <Link href={`/blog/${article.slug}`} className="line-clamp-1 text-sm font-medium hover:text-primary">
                      {article.title}
                    </Link>
                    <p className="text-[11px] text-muted-foreground">
                      {article.raw.toLocaleString()} visits · {article.qualified.toLocaleString()} verified
                    </p>
                  </div>
                  <span className="shrink-0 font-display text-sm font-bold tabular-nums">
                    {article.qualified.toLocaleString()}
                  </span>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section aria-labelledby="activity-heading">
          <h2 id="activity-heading" className="mb-2 font-display text-sm font-semibold uppercase tracking-wider text-muted-foreground">
            Recent activity
          </h2>
          <ActivityFeed activity={overview.activity} />
        </section>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <TrustProgress level={trust} approvedCount={overview.approvedCount} />
        <EarningsCard />
      </div>

      <section aria-labelledby="next-heading" className="studio-card p-4">
        <h2 id="next-heading" className="font-display text-sm font-semibold">
          What to do next
        </h2>
        <ul className="mt-2 grid gap-2 text-sm">
          <li className="flex items-center gap-2">
            <FileText className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <Link href="/contributor/articles" className="hover:underline">
              Open your articles and finish a draft
            </Link>
            <ArrowRight className="ml-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </li>
          <li className="flex items-center gap-2">
            <Clock className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
            <Link href="/contributor/help" className="hover:underline">
              Read the writing guidelines before you submit
            </Link>
            <ArrowRight className="ml-auto h-4 w-4 text-muted-foreground" aria-hidden="true" />
          </li>
        </ul>
      </section>
    </div>
  )
}
