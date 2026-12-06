import { NextResponse } from "next/server"
import { aggregateDailyQualifiedViews, pruneRawViewEvents } from "@/lib/contributors/view-events"
import { VIEW_RAW_RETENTION_DAYS } from "@/lib/contributors/constants"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Nightly roll-up and prune for the qualified-view pipeline.
 *
 * Follows the site's existing cron convention: `Authorization: Bearer
 * $CRON_SECRET` (see app/api/cron/push-drain). Runs in one request:
 *   1. aggregate every raw event into post_daily_qualified_views (idempotent,
 *      so a re-run or a missed day heals itself);
 *   2. delete raw events older than the retention window.
 *
 * Safe to call more than once a day.
 */

function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`)
}

async function handle(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })
  const url = new URL(request.url)
  const dry = url.searchParams.get("dry") === "1"

  if (dry) {
    return NextResponse.json({ ok: true, dry: true, retentionDays: VIEW_RAW_RETENTION_DAYS })
  }

  try {
    const aggregated = await aggregateDailyQualifiedViews()
    const pruned = await pruneRawViewEvents()
    return NextResponse.json({
      ok: true,
      aggregatedDays: aggregated.rows,
      prunedEvents: pruned.deleted,
      retentionDays: VIEW_RAW_RETENTION_DAYS,
    })
  } catch {
    return NextResponse.json({ ok: false, error: "Aggregation failed" }, { status: 500 })
  }
}

export async function GET(request: Request) {
  return handle(request)
}

export async function POST(request: Request) {
  return handle(request)
}
