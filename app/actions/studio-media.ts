"use server"

/**
 * Media library defaults.
 *
 * `setMediaAssetText` writes the alt text and credit that a FUTURE use of an
 * image starts with. It deliberately does not touch any document: an article
 * that is already published keeps the words it was published with, and the
 * screen says so.
 */

import { revalidatePath } from "next/cache"
import { getContributor, getAdminSession } from "@/lib/contributors/session"
import { getMediaAsset, setMediaAssetText } from "@/lib/studio/media-assets"

export async function setMediaAssetDefaultsAction(input: {
  id: number
  alt?: string
  credit?: string
}): Promise<{ ok: boolean; message: string }> {
  const contributor = await getContributor()
  const admin = contributor ? null : await getAdminSession()
  if (!contributor && !admin) return { ok: false, message: "Sign in to change this." }

  const id = Number(input.id)
  if (!Number.isInteger(id) || id <= 0) return { ok: false, message: "That image was not found." }

  const asset = await getMediaAsset(id)
  if (!asset) return { ok: false, message: "That image was not found." }
  // A contributor may only describe their own uploads.
  if (contributor && asset.contributorId !== contributor.id) {
    return { ok: false, message: "That image belongs to someone else." }
  }

  const alt = typeof input.alt === "string" ? input.alt.trim().slice(0, 300) : undefined
  const credit = typeof input.credit === "string" ? input.credit.trim().slice(0, 200) : undefined
  const saved = await setMediaAssetText(id, { alt: alt ?? null, credit: credit ?? null })
  revalidatePath("/admin/studio/media")
  return saved
    ? { ok: true, message: "Saved as the default for future uses. Published articles are unchanged." }
    : { ok: false, message: "The library is not available right now." }
}
