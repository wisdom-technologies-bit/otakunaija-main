import { NextResponse } from "next/server"
import { ADMIN_EMAIL, getCurrentSession } from "@/lib/auth"
import { getContributor } from "@/lib/contributors/session"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"
import { isCloudinaryConfigured, uploadImageBuffer } from "@/lib/cloudinary"
import { uploadFolder, type UploadActor } from "@/lib/studio/upload-service"
import { fetchRemoteImage, parseImportUrl } from "@/lib/studio/import-image"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Turns a pasted image URL into an asset we host.
 *
 * Hotlinking a picture is how an article breaks a year later, so the studio
 * downloads the file once and stores it like any other upload. The fetching
 * rules (no private hosts, byte ceiling, sniffed bytes) live in
 * lib/studio/import-image.ts and are tested there; this route only decides who
 * may ask and where the file is filed.
 */

const importLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000 })

async function actorFor(): Promise<UploadActor | null> {
  const session = await getCurrentSession()
  if (session && session.email.toLowerCase() === ADMIN_EMAIL) {
    return { role: "admin", email: session.email }
  }
  const contributor = await getContributor()
  if (contributor) return { role: "contributor", contributorId: contributor.id }
  return null
}

export async function POST(request: Request) {
  const actor = await actorFor()
  if (!actor) {
    return NextResponse.json({ ok: false, error: "Sign in to add images." }, { status: 401 })
  }

  const key = actor.role === "admin" ? `import:admin:${actor.email}` : `import:contributor:${actor.contributorId}`
  if (!importLimiter.attempt(key, new Date())) {
    return NextResponse.json({ ok: false, error: "Too many imports. Try again later." }, { status: 429 })
  }

  let body: { url?: unknown }
  try {
    body = (await request.json()) as { url?: unknown }
  } catch {
    return NextResponse.json({ ok: false, error: "Invalid request." }, { status: 400 })
  }

  const url = parseImportUrl(body.url)
  if (!url) {
    return NextResponse.json({ ok: false, error: "That is not a public image link." }, { status: 400 })
  }

  if (!isCloudinaryConfigured()) {
    return NextResponse.json({ ok: false, error: "Image upload is not configured." }, { status: 503 })
  }

  const fetched = await fetchRemoteImage(url)
  if (!fetched.ok) {
    return NextResponse.json({ ok: false, error: fetched.error }, { status: fetched.status })
  }

  try {
    const uploaded = await uploadImageBuffer(fetched.buffer, uploadFolder(actor, "inline"), { stripMetadata: true })
    return NextResponse.json({
      ok: true,
      url: uploaded.url,
      asset: {
        publicId: uploaded.publicId,
        url: uploaded.url,
        width: uploaded.width,
        height: uploaded.height,
        bytes: uploaded.bytes,
        format: uploaded.format || fetched.ext,
        kind: "inline",
      },
      source: url.toString(),
    })
  } catch {
    return NextResponse.json({ ok: false, error: "That image could not be stored." }, { status: 502 })
  }
}
