/**
 * Image rules for contributor content.
 *
 * Two separate concerns:
 *  1. Uploads: magic-byte sniffing (the browser's declared MIME type is never
 *     trusted), a size ceiling, and EXIF stripping.
 *  2. Body images: the markdown may only point at OUR image hosts, so a
 *     contributor cannot hotlink someone else's server (bandwidth theft, mixed
 *     content, and an image that can change after review).
 */

import { INLINE_IMAGE_MAX_BYTES, AVATAR_MAX_BYTES } from "./constants"

export type ImageKind = "avatar" | "cover" | "inline"

export const IMAGE_MAX_BYTES: Record<ImageKind, number> = {
  avatar: AVATAR_MAX_BYTES,
  cover: INLINE_IMAGE_MAX_BYTES,
  inline: INLINE_IMAGE_MAX_BYTES,
}

export type SniffedImage = { mime: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" }

/**
 * Detects jpeg/png/webp from the bytes themselves.
 * Returns null for anything else, including SVG (which can carry script) and
 * GIF (not needed here).
 */
export function sniffImage(buffer: Buffer): SniffedImage | null {
  if (buffer.length < 12) return null
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" }
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (png.every((byte, index) => buffer[index] === byte)) {
    return { mime: "image/png", ext: "png" }
  }
  // WebP: "RIFF" .... "WEBP"
  if (
    buffer.toString("ascii", 0, 4) === "RIFF" &&
    buffer.toString("ascii", 8, 12) === "WEBP"
  ) {
    return { mime: "image/webp", ext: "webp" }
  }
  return null
}

/** The Cloudinary cloud we upload to, if configured. */
export function cloudinaryCloudName(env: NodeJS.ProcessEnv = process.env): string | null {
  const value = (env.CLOUDINARY_CLOUD_NAME ?? env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ?? "").trim()
  return value || null
}

function hostOf(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase()
  } catch {
    return null
  }
}

/** Hosts an inline body image may come from: our Cloudinary and our R2 bucket. */
export function allowedImageHosts(env: NodeJS.ProcessEnv = process.env): string[] {
  const hosts = ["res.cloudinary.com"]
  const r2 = (env.R2_PUBLIC_URL ?? "").trim()
  if (r2) {
    const host = hostOf(r2)
    if (host) hosts.push(host)
  }
  return hosts
}

/**
 * True only for https URLs on our own image hosts. When Cloudinary is
 * configured, a res.cloudinary.com URL must also be inside our cloud, so a
 * contributor cannot point at somebody else's Cloudinary account.
 */
export function isOurImageUrl(url: string | null | undefined, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!url) return false
  let parsed: URL
  try {
    parsed = new URL(url.trim())
  } catch {
    return false
  }
  if (parsed.protocol !== "https:") return false
  const host = parsed.hostname.toLowerCase()
  if (!allowedImageHosts(env).includes(host)) return false
  if (host === "res.cloudinary.com") {
    const cloud = cloudinaryCloudName(env)
    if (!cloud) return false
    return parsed.pathname.startsWith(`/${cloud}/`)
  }
  return true
}

/** Markdown image targets, in document order. */
export function extractMarkdownImageUrls(markdown: string): string[] {
  const urls: string[] = []
  const regex = /!\[[^\]]*\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)/g
  let match: RegExpExecArray | null
  while ((match = regex.exec(markdown)) !== null) {
    if (match[1]) urls.push(match[1])
  }
  return urls
}

/** The first hotlinked image in the body, or null when every image is ours. */
export function firstHotlinkedImage(markdown: string, env: NodeJS.ProcessEnv = process.env): string | null {
  for (const url of extractMarkdownImageUrls(markdown)) {
    if (!isOurImageUrl(url, env)) return url
  }
  return null
}

/** Folder naming keeps each contributor's uploads together in Cloudinary. */
export function contributorUploadFolder(contributorId: number, kind: ImageKind): string {
  return `otakunaija/contributors/${contributorId}/${kind}`
}
