import { NextResponse } from "next/server"
import { getContributor } from "@/lib/contributors/session"
import { uploadImageBuffer, isCloudinaryConfigured } from "@/lib/cloudinary"
import { IMAGE_MAX_BYTES, contributorUploadFolder, sniffImage, type ImageKind } from "@/lib/contributors/images"
import { createRateLimiter } from "@/lib/newsletter/rate-limit"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * The only way contributor images reach storage.
 *
 * - requires a contributor session (the admin cookie is not accepted: this
 *   reads the contributor cookie only)
 * - sniffs the magic bytes; the browser's content-type is ignored
 * - rejects anything that is not jpeg/png/webp (SVG can carry script)
 * - caps the size per kind
 * - uploads into otakunaija/contributors/<id>/<kind>, so one contributor's
 *   files are together and easy to remove
 * - strips EXIF (including GPS) via Cloudinary
 * - rate limited per contributor, so one account cannot fill the bucket
 */

const uploadLimiter = createRateLimiter({ limit: 20, windowMs: 60 * 60 * 1000 })

const KINDS: ImageKind[] = ["avatar", "cover", "inline"]

export async function POST(request: Request) {
  const contributor = await getContributor()
  if (!contributor) {
    return NextResponse.json({ ok: false, error: "Sign in to upload images." }, { status: 401 })
  }

  if (!isCloudinaryConfigured()) {
    return NextResponse.json({ ok: false, error: "Image upload is not configured." }, { status: 503 })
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

  const kindValue = String(formData.get("kind") ?? "inline")
  const kind = (KINDS as string[]).includes(kindValue) ? (kindValue as ImageKind) : "inline"
  const file = formData.get("file")

  if (!(file instanceof File)) {
    return NextResponse.json({ ok: false, error: "Choose an image to upload." }, { status: 400 })
  }

  const limit = IMAGE_MAX_BYTES[kind]
  if (file.size <= 0 || file.size > limit) {
    return NextResponse.json(
      { ok: false, error: `That image is too large. The limit is ${Math.round(limit / (1024 * 1024))} MB.` },
      { status: 413 },
    )
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const sniffed = sniffImage(buffer)
  if (!sniffed) {
    return NextResponse.json(
      { ok: false, error: "Use a JPEG, PNG or WebP image." },
      { status: 415 },
    )
  }

  try {
    const uploaded = await uploadImageBuffer(buffer, contributorUploadFolder(contributor.id, kind), {
      stripMetadata: true,
    })
    return NextResponse.json({ ok: true, url: uploaded.url })
  } catch {
    return NextResponse.json({ ok: false, error: "Upload failed. Please try again." }, { status: 502 })
  }
}
