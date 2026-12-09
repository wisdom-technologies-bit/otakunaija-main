import { NextResponse } from "next/server"
import { getContributor } from "@/lib/contributors/session"
import { saveSubmissionDraftGuarded } from "@/lib/contributors/repo"
import { prepareStudio } from "@/lib/studio/prepare"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * The last-chance save, for `pagehide`.
 *
 * A server action cannot be sent with `keepalive`, so the editor posts here from
 * `navigator.sendBeacon` when the tab is closing: the request survives the page
 * going away, which a normal fetch does not. It runs the same validation and the
 * same version guard as the action, so a beacon can never write something the
 * editor would have refused, and it can never overwrite a newer copy.
 *
 * The response is ignored by the page (a beacon cannot read it); the editor's
 * local snapshot is still the fallback if this request never arrives.
 */

const beaconLimiter = createRateLimiter({ limit: 60, windowMs: 10 * 60 * 1000 })

type Body = {
  id?: number
  baseVersion?: number | null
  payload?: unknown
}

export async function POST(request: Request) {
  const contributor = await getContributor()
  if (!contributor) {
    return NextResponse.json({ ok: false, error: "Sign in to save." }, { status: 401 })
  }

  if (!beaconLimiter.attempt(`beacon:${contributor.id}`, new Date())) {
    return NextResponse.json({ ok: false, error: "Too many saves." }, { status: 429 })
  }

  let body: Body
  try {
    body = (await request.json()) as Body
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid save." }, { status: 400 })
  }

  const id = Number(body.id)
  if (!Number.isInteger(id) || id <= 0) {
    return NextResponse.json({ ok: false, error: "Invalid draft." }, { status: 400 })
  }

  const prepared = prepareStudio(body.payload as never, "contributor")
  if (!prepared.ok) {
    return NextResponse.json({ ok: false, error: prepared.message }, { status: 422 })
  }

  const outcome = await saveSubmissionDraftGuarded(
    id,
    contributor.id,
    {
      title: prepared.meta.title,
      excerpt: prepared.meta.excerpt,
      category: prepared.meta.category,
      tags: prepared.meta.tags,
      coverImage: prepared.meta.coverImage,
      coverCredit: prepared.meta.coverCredit,
      contentMd: prepared.markdown,
      contentJson: prepared.doc,
      sources: prepared.meta.sources,
      wordCount: prepared.wordCount,
      readTimeOverride: prepared.meta.readTime,
    },
    typeof body.baseVersion === "number" ? body.baseVersion : null,
  )

  if (outcome.status === "conflict") {
    // The beacon cannot show a dialog, so it says so and the next open offers
    // the local snapshot back instead of pretending the write landed.
    return NextResponse.json({ ok: false, conflict: true, version: outcome.row.version }, { status: 409 })
  }
  if (outcome.status === "not-found") {
    return NextResponse.json({ ok: false, error: "That draft is not editable." }, { status: 404 })
  }
  return NextResponse.json({ ok: true, version: outcome.row.version })
}
