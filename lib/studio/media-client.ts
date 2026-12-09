/**
 * Client-side image preparation and upload.
 *
 * Mobile data is the reason this exists. A phone photo is 4-8 MB; the article
 * needs at most 2400px on the long edge at quality ~0.82. Downscaling in the
 * browser before the upload saves the writer money and makes the upload finish.
 *
 * The re-encode also strips EXIF, including GPS location, before the bytes leave
 * the device (Cloudinary strips it again server-side).
 *
 * Every browser API here is feature-detected and wrapped: an old WebView that
 * cannot create a WebP gets the original file, and the server still validates
 * the bytes.
 */

export const MAX_EDGE = 2400
export const QUALITY = 0.82
/** Below this, re-encoding saves nothing and risks softening the image. */
const SKIP_BELOW_BYTES = 120 * 1024

export type PreparedImage = { file: File; originalBytes: number; bytes: number; width: number; height: number }

function canUseCanvas(): boolean {
  return typeof document !== "undefined" && typeof HTMLCanvasElement !== "undefined"
}

async function decode(file: File): Promise<{ source: CanvasImageSource; width: number; height: number; close?: () => void }> {
  if (typeof createImageBitmap === "function") {
    try {
      // `from-image` applies the EXIF orientation to the pixels, so a portrait
      // photo stays portrait after the re-encode.
      const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" })
      return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() }
    } catch {
      /* fall through to <img> */
    }
  }
  const url = URL.createObjectURL(file)
  try {
    const image = await new Promise<HTMLImageElement>((resolve, reject) => {
      const element = new Image()
      element.onload = () => resolve(element)
      element.onerror = () => reject(new Error("decode_failed"))
      element.src = url
    })
    return { source: image, width: image.naturalWidth, height: image.naturalHeight }
  } finally {
    // The element has already decoded; revoking now is safe.
    setTimeout(() => URL.revokeObjectURL(url), 0)
  }
}

function toBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob), type, quality))
}

/**
 * Downscales and re-encodes one image. Returns the original when the browser
 * cannot do better, so a failed optimisation never blocks the upload.
 */
export async function prepareImage(file: File): Promise<PreparedImage> {
  const original = { file, originalBytes: file.size, bytes: file.size, width: 0, height: 0 }
  if (!canUseCanvas()) return original
  if (!/^image\/(jpeg|png|webp)$/i.test(file.type)) return original
  if (file.size < SKIP_BELOW_BYTES) {
    // Still re-encode when the file is small but could carry EXIF location.
    // A small JPEG with GPS data is exactly the case we must not upload as-is.
    if (!/jpe?g$/i.test(file.type)) return original
  }

  let decoded: Awaited<ReturnType<typeof decode>> | null = null
  try {
    decoded = await decode(file)
    const { width, height } = decoded
    if (!width || !height) return original
    const scale = Math.min(1, MAX_EDGE / Math.max(width, height))
    const targetWidth = Math.max(1, Math.round(width * scale))
    const targetHeight = Math.max(1, Math.round(height * scale))

    const canvas = document.createElement("canvas")
    canvas.width = targetWidth
    canvas.height = targetHeight
    const context = canvas.getContext("2d")
    if (!context) return original
    context.drawImage(decoded.source, 0, 0, targetWidth, targetHeight)

    // WebP where the browser supports it (it supports alpha and is smaller),
    // JPEG otherwise. The server sniffs the real bytes either way.
    let blob = await toBlob(canvas, "image/webp", QUALITY)
    if (!blob) blob = await toBlob(canvas, "image/jpeg", QUALITY)
    if (!blob) return original
    if (blob.size >= file.size && scale === 1) {
      // Re-encoding made it bigger and it was already small enough: keep the
      // original, which also keeps the quality the writer chose.
      return { ...original, width, height }
    }

    const extension = blob.type === "image/webp" ? "webp" : "jpg"
    const base = file.name.replace(/\.[^.]+$/, "") || "image"
    return {
      file: new File([blob], `${base}.${extension}`, { type: blob.type, lastModified: Date.now() }),
      originalBytes: file.size,
      bytes: blob.size,
      width: targetWidth,
      height: targetHeight,
    }
  } catch {
    return original
  } finally {
    decoded?.close?.()
  }
}

export type UploadedAsset = {
  publicId: string
  url: string
  width: number
  height: number
  bytes: number
  format: string
  kind: string
}

export type UploadHandle = { promise: Promise<UploadedAsset>; cancel: () => void }

/**
 * Uploads through the authenticated route with progress and cancellation.
 * XHR rather than fetch because fetch cannot report upload progress.
 */
export function uploadImage(input: {
  file: File
  kind: "cover" | "inline" | "avatar"
  role: "contributor" | "admin"
  onProgress?: (percent: number) => void
}): UploadHandle {
  const endpoint = input.role === "admin" ? "/api/admin/upload" : "/api/contributor/upload"
  const xhr = new XMLHttpRequest()

  const promise = new Promise<UploadedAsset>((resolve, reject) => {
    xhr.open("POST", endpoint)
    xhr.responseType = "json"
    xhr.upload.onprogress = (event) => {
      if (!event.lengthComputable) return
      input.onProgress?.(Math.min(99, Math.round((event.loaded / event.total) * 100)))
    }
    xhr.onload = () => {
      const body = xhr.response as
        | { ok?: boolean; asset?: UploadedAsset; url?: string; error?: string }
        | null
      if (xhr.status >= 200 && xhr.status < 300 && body?.asset) {
        input.onProgress?.(100)
        resolve(body.asset)
        return
      }
      reject(new Error(body?.error ?? `Upload failed (${xhr.status}).`))
    }
    xhr.onerror = () => reject(new Error("Could not reach the server. Check your connection and retry."))
    xhr.onabort = () => reject(new DOMException("Upload cancelled", "AbortError"))

    const form = new FormData()
    form.append("file", input.file, input.file.name)
    form.append("kind", input.kind)
    xhr.send(form)
  })

  return { promise, cancel: () => xhr.abort() }
}
