import { NextResponse } from "next/server"
import { getContributor } from "@/lib/contributors/session"
import { getAnalytics } from "@/lib/studio/queries"
import { ANALYTICS_RANGES, type AnalyticsRange } from "@/lib/studio/constants"

export const dynamic = "force-dynamic"

function csvCell(value: string | number): string {
  const text = String(value)
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text
}

/**
 * CSV export of the signed-in contributor's OWN rows.
 *
 * The contributor id comes from the verified session cookie, never from the
 * query string, so this cannot be used to export someone else's numbers.
 */
export async function GET(request: Request) {
  const contributor = await getContributor()
  if (!contributor) {
    return NextResponse.json({ error: "Not signed in" }, { status: 401 })
  }

  const url = new URL(request.url)
  const parsed = Number(url.searchParams.get("days"))
  const range = (ANALYTICS_RANGES as readonly number[]).includes(parsed) ? (parsed as AnalyticsRange) : 30

  const data = await getAnalytics(contributor.id, range)
  const header = ["article", "slug", "published_at", "verified_unique_views", "all_visits", "filtered_out"]
  const lines = [header.join(",")]
  for (const row of data.rows) {
    lines.push(
      [row.title, row.slug, row.publishedAt, row.qualified, row.raw, row.disqualified].map(csvCell).join(","),
    )
  }
  lines.push(
    ["TOTAL", "", "", data.totals.qualified, data.totals.raw, data.totals.raw - data.totals.qualified]
      .map(csvCell)
      .join(","),
  )

  return new NextResponse(`${lines.join("\n")}\n`, {
    headers: {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": `attachment; filename="otakunaija-analytics-${range}d.csv"`,
      "cache-control": "no-store",
    },
  })
}
