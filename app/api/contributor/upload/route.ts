import { NextResponse } from "next/server"
import { getContributor } from "@/lib/contributors/session"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"
import { acceptImageUpload } from "@/lib/studio/upload-service"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * The only way contributor images reach storage.
 *
 * - requires a contributor session (the admin cookie is not accepted: this
 *   reads the contributor cookie only)
 * - every acceptance rule (magic bytes, size, folder, EXIF) lives in
 *   lib/studio/upload-service.ts so it is shared with the admin route and can be
 *   tested without a request context
 * - the folder comes from the SESSION, so a contributor cannot write into
 *   another contributor's folder even by sending a contributorId field
 * - rate limited per contributor, so one account cannot fill the bucket
 */

const uploadLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000 })

export async function POST(request: Request) {
  const contributor = await getContributor()
  if (!contributor) {
    return NextResponse.json({ ok: false, error: "Sign in to upload images." }, { status: 401 })
  }

  if (!uploadLimiter.attempt(`upload:${contributor.id}`, new Date())) {
    return NextResponse.json({ ok: false, error: "Too many uploads. Try again later." }, { status: 429 })
  }

  let formData: FormData
  try {
    formData = await request.formData()
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid upload." }, { status: 400 })
  }

  const result = await acceptImageUpload({
    actor: { role: "contributor", contributorId: contributor.id },
    formData,
    kind: String(formData.get("kind") ?? "inline"),
  })
  return NextResponse.json(result.body, { status: result.status })
}
