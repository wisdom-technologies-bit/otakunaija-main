import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { Download, Info } from "lucide-react"
import { getContributor } from "@/lib/contributors/session"
import { getAnalytics } from "@/lib/studio/queries"
import { ANALYTICS_RANGES, type AnalyticsRange } from "@/lib/studio/constants"
import { formatDate } from "@/lib/post-meta"

export const metadata: Metadata = {
  title: "Analytics",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

const REASON_LABEL: Record<string, string> = {
  bot: "automated or crawler traffic",
  own: "your own visits",
  no_interaction: "no scroll or tap",
  short_dwell: "less than ten seconds visible",
  rate_limited: "too many requests from one connection",
  duplicate: "repeat visits the same day",
  unknown: "other",
}

export default async function AnalyticsPage({
  searchParams,
}: {
  searchParams: Promise<{ days?: string }>
}) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor%2Fanalytics")

  const params = await searchParams
  const parsed = Number(params.days)
  const range = (ANALYTICS_RANGES as readonly number[]).includes(parsed) ? (parsed as AnalyticsRange) : 30

  const data = await getAnalytics(contributor.id, range)

  return (
    <div className="space-y-4">
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight">Analytics</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Views on the articles published under your name. Only your own articles are counted here.
        </p>
      </header>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <nav aria-label="Date range" className="inline-flex rounded-lg border border-border bg-card p-0.5">
          {ANALYTICS_RANGES.map((days) => (
            <Link
              key={days}
              href={`/contributor/analytics?days=${days}`}
              aria-current={range === days ? "page" : undefined}
              className={`studio-tap rounded-md px-3 py-1.5 text-xs font-semibold ${
                range === days ? "bg-primary text-primary-foreground" : "text-foreground/70 hover:bg-muted"
              }`}
            >
              {days} days
            </Link>
          ))}
        </nav>
        <a
          href={`/api/contributor/analytics/export?days=${range}`}
          className="studio-tap inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3 py-2 text-xs font-semibold hover:bg-muted"
        >
          <Download className="h-4 w-4" aria-hidden="true" /> Export CSV
        </a>
      </div>

      <div className="grid gap-3 sm:grid-cols-3">
        <div className="studio-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Verified views</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">{data.totals.qualified.toLocaleString()}</p>
        </div>
        <div className="studio-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">All visits</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">{data.totals.raw.toLocaleString()}</p>
        </div>
        <div className="studio-card p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">Filtered out</p>
          <p className="mt-1 font-display text-2xl font-bold tabular-nums">
            {(data.totals.raw - data.totals.qualified).toLocaleString()}
          </p>
        </div>
      </div>

      <section aria-labelledby="why-heading" className="rounded-xl border border-border bg-muted/30 p-4">
        <h2 id="why-heading" className="flex items-center gap-1.5 font-display text-sm font-semibold">
          <Info className="h-4 w-4 text-primary" aria-hidden="true" /> Why verified differs from all visits
        </h2>
        <p className="mt-1 text-xs leading-relaxed text-foreground/80">
          A visit counts as verified when a real reader opened the article, stayed at least ten seconds, and interacted
          with the page. Crawlers, our own checks, repeat visits from the same device on the same day, and very short
          visits are recorded but filtered out, because ad networks do not pay for them and paying writers for them
          would be wrong.
        </p>
        {data.reasons.length > 0 ? (
          <ul className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
            {data.reasons.map((reason) => (
              <li key={reason.reason}>
                {REASON_LABEL[reason.reason] ?? reason.reason}: <strong className="text-foreground">{reason.count}</strong>
              </li>
            ))}
          </ul>
        ) : null}
      </section>

      {data.rows.length === 0 ? (
        <div className="studio-card px-4 py-10 text-center">
          <p className="text-sm text-muted-foreground">
            No published articles in this window. Analytics appear once an editor publishes your work.
          </p>
        </div>
      ) : (
        <div className="studio-card overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">Per-article views for the last {range} days</caption>
            <thead className="border-b border-border text-[11px] uppercase tracking-wider text-muted-foreground">
              <tr>
                <th scope="col" className="px-4 py-2 font-semibold">Article</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">Verified</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">All visits</th>
                <th scope="col" className="px-4 py-2 text-right font-semibold">Filtered</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {data.rows.map((row) => (
                <tr key={row.postId}>
                  <td className="max-w-[24rem] px-4 py-3">
                    <Link href={`/blog/${row.slug}`} className="line-clamp-1 font-medium hover:text-primary">
                      {row.title}
                    </Link>
                    <p className="text-[11px] text-muted-foreground">Published {formatDate(row.publishedAt)}</p>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-semibold">{row.qualified.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{row.raw.toLocaleString()}</td>
                  <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{row.disqualified.toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
