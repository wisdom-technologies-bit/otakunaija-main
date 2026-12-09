/**
 * The one place an image becomes a studio asset.
 *
 * The route handlers only resolve WHO is asking; every decision about what is
 * accepted lives here, so the rules are the same for contributors and admins and
 * can be tested without a Next request context:
 *
 *   - the bytes are sniffed (the browser's content-type and the file extension
 *     are both ignored, so "cat.jpg" containing a script is refused)
 *   - a per-kind size ceiling
 *   - the folder is derived from the SESSION, never from the request body, so a
 *     contributor cannot write into another contributor's folder
 *   - EXIF (including GPS) is stripped by Cloudinary
 */

import { isCloudinaryConfigured, uploadImageBuffer, type UploadedImage } from "@/lib/cloudinary"
import { recordMediaAsset } from "@/lib/studio/media-assets"
import {
  IMAGE_MAX_BYTES,
  contributorUploadFolder,
  sniffImage,
  type ImageKind,
} from "@/lib/contributors/images"

export type UploadActor = { role: "contributor"; contributorId: number } | { role: "admin"; email: string }

export type UploadResponse = {
  status: number
  body:
    | { ok: true; asset: StudioAsset; url: string }
    | { ok: false; error: string }
}

export type StudioAsset = {
  publicId: string
  url: string
  width: number
  height: number
  bytes: number
  format: string
  kind: ImageKind
}

const KINDS: ImageKind[] = ["avatar", "cover", "inline"]

export function isImageKind(value: unknown): value is ImageKind {
  return typeof value === "string" && (KINDS as string[]).includes(value)
}

/** Folder per actor. The session decides it; the request cannot. */
export function uploadFolder(actor: UploadActor, kind: ImageKind): string {
  if (actor.role === "contributor") return contributorUploadFolder(actor.contributorId, kind)
  return `otakunaija/admin/${kind}`
}

export async function acceptImageUpload(input: {
  actor: UploadActor | null
  formData: FormData
  kind?: string
}): Promise<UploadResponse> {
  const { actor, formData } = input
  if (!actor) return { status: 401, body: { ok: false, error: "Sign in to upload images." } }

  if (!isCloudinaryConfigured()) {
    return { status: 503, body: { ok: false, error: "Image upload is not configured." } }
  }

  const kind: ImageKind = isImageKind(input.kind) ? input.kind : "inline"
  const file = formData.get("file")
  if (!(file instanceof File)) {
    return { status: 400, body: { ok: false, error: "Choose an image to upload." } }
  }

  const limit = IMAGE_MAX_BYTES[kind]
  if (file.size <= 0 || file.size > limit) {
    return {
      status: 413,
      body: {
        ok: false,
        error: `That image is too large. The limit is ${Math.round(limit / (1024 * 1024))} MB.`,
      },
    }
  }

  const buffer = Buffer.from(await file.arrayBuffer())
  const sniffed = sniffImage(buffer)
  if (!sniffed) {
    return { status: 415, body: { ok: false, error: "Use a JPEG, PNG or WebP image." } }
  }

  try {
    const uploaded: UploadedImage = await uploadImageBuffer(buffer, uploadFolder(actor, kind), {
      stripMetadata: true,
    })
    // Recorded in the media library. It returns null when the SQL has not been
    // run, and never throws: a successful upload must not be turned into an
    // error by bookkeeping.
    await recordMediaAsset(
      {
        publicId: uploaded.publicId,
        url: uploaded.url,
        kind,
        format: uploaded.format || sniffed.ext,
        width: uploaded.width,
        height: uploaded.height,
        bytes: uploaded.bytes,
      },
      actor,
    )
    return {
      status: 200,
      body: {
        ok: true,
        url: uploaded.url,
        asset: {
          publicId: uploaded.publicId,
          url: uploaded.url,
          width: uploaded.width,
          height: uploaded.height,
          bytes: uploaded.bytes,
          format: uploaded.format || sniffed.ext,
          kind,
        },
      },
    }
  } catch {
    return { status: 502, body: { ok: false, error: "Upload failed. Please try again." } }
  }
}
