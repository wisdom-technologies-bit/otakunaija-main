import { NextResponse } from "next/server"
import { revalidatePath } from "next/cache"
import { logOnce } from "@/lib/log-once"
import { dueScheduledSubmissions } from "@/lib/studio/workflow-repo"
import { publishScheduledSubmission } from "@/lib/contributors/scheduled-publish"
import { drainBroadcastQueue } from "@/lib/contributors/broadcast-email"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * The publisher's clock (prompt 54 Part 4.4).
 *
 * Runs every minute. Three jobs, in this order, each isolated so one failure
 * cannot strand the others:
 *   1. publish every approved submission whose time has come
 *   2. drain the broadcast email queue (Part 1.3)
 *
 * The breaking badge needs no job: it is a timestamp the reader compares
 * against, so it expires by itself and a missed cron cannot leave it stuck.
 *
 * `?dry=1` reports what it would do and writes nothing.
 */
function authorized(request: Request) {
  const secret = process.env.CRON_SECRET
  return Boolean(secret && request.headers.get("authorization") === `Bearer ${secret}`)
}

async function handle(request: Request) {
  if (!authorized(request)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 })

  const url = new URL(request.url)
  const dry = url.searchParams.get("dry") === "1"
  const now = new Date()

  const due = await dueScheduledSubmissions(now, 25)
  const published: { id: number; slug: string }[] = []
  const failed: { id: number; reason: string }[] = []

  if (!dry) {
    for (const submission of due) {
      try {
        const outcome = await publishScheduledSubmission(submission.id, { now })
        if (outcome.ok) {
          published.push({ id: submission.id, slug: outcome.slug })
          // The article is live now; the cached copy of the page and the feeds
          // must stop being the old one.
          revalidatePath(`/blog/${outcome.slug}`)
          revalidatePath("/blog")
          revalidatePath("/sitemap.xml")
          revalidatePath("/rss.xml")
          revalidatePath("/admin/submissions")
        }
        else failed.push({ id: submission.id, reason: outcome.reason })
      } catch (error) {
        logOnce("publish-due-submission", error)
        failed.push({ id: submission.id, reason: "error" })
      }
    }
  }

  // The queue has its own retry policy and its own "no API key, leave it alone"
  // guard; a dry run must not burn a retry, so it is simply skipped.
  let email: { sent: number; failed: number; retried: number; skipped: boolean } | null = null
  if (!dry) {
    try {
      email = await drainBroadcastQueue()
    } catch (error) {
      logOnce("publish-due-email", error)
    }
  }

  return NextResponse.json({
    dry,
    due: due.length,
    published,
    failed,
    email,
  })
}

export async function GET(request: Request) {
  return handle(request)
}

export async function POST(request: Request) {
  return handle(request)
}
