/**
 * Turning an AniList result into one of OUR entities.
 *
 * The cover is re-uploaded to Cloudinary through the shared safe fetcher: the
 * site never hotlinks AniList's CDN, so an image cannot vanish or change under
 * a published article. The summary is left empty on purpose; copying AniList's
 * description verbatim would be someone else's writing on our page.
 */
import type { AniListResult } from "./anilist"
import { createEntity, entitiesAvailable, getEntityById, listEntities } from "./queries"
import type { Entity, EntityType } from "./types"
import { fetchRemoteImage, parseImportUrl } from "@/lib/studio/import-image"
import { uploadImageBuffer, isCloudinaryConfigured } from "@/lib/cloudinary"

const KIND_TO_TYPE: Record<AniListResult["kind"], EntityType> = {
  anime: "anime",
  manga: "manga",
  character: "character",
  staff: "person",
  studio: "studio",
}

export type ImportOutcome =
  | { ok: true; entity: Entity; created: boolean }
  | { ok: false; error: string; existingId?: number }

async function findDuplicate(type: EntityType, anilistId: number): Promise<Entity | null> {
  const page = await listEntities({ type, pageSize: 100, query: "" })
  const match = page?.rows.find((row) => row.anilistId === anilistId)
  return match ?? null
}

async function uploadCover(url: string | null): Promise<{ url: string; publicId: string } | null> {
  if (!url || !isCloudinaryConfigured()) return null
  const parsed = parseImportUrl(url)
  if (!parsed) return null
  const image = await fetchRemoteImage(parsed)
  if (!image.ok) return null
  try {
    const uploaded = await uploadImageBuffer(image.buffer, "otakunaija/entities")
    return { url: uploaded.url, publicId: uploaded.publicId }
  } catch {
    return null
  }
}

export async function importFromAniList(result: AniListResult, actor: string): Promise<ImportOutcome> {
  if (!(await entitiesAvailable())) {
    return { ok: false, error: "The entity tables are not installed yet. Run docs/sql/entities-53.sql." }
  }
  const type = KIND_TO_TYPE[result.kind]
  const existing = await findDuplicate(type, result.anilistId)
  if (existing) {
    return { ok: false, error: `"${existing.name}" is already in OtakuNaija.`, existingId: existing.id }
  }

  const cover = await uploadCover(result.coverImage)

  const aliases = [result.englishTitle, ...result.synonyms]
    .filter((value): value is string => Boolean(value && value.trim()))
    .filter((value) => value.trim().toLowerCase() !== result.title.trim().toLowerCase())

  const entity = await createEntity(
    {
      type,
      name: result.title,
      nativeName: result.nativeTitle,
      aliases,
      summary: null,
      facts: result.facts as Entity["facts"],
      anilistId: result.anilistId,
      imageUrl: cover?.url ?? null,
      imagePublicId: cover?.publicId ?? null,
      imageAlt: result.title,
      imageCredit: "AniList",
      status: "active",
      createdByType: "admin",
      createdBy: actor,
    },
    actor,
  )

  if (!entity) return { ok: false, error: "The entity could not be saved." }
  return { ok: true, entity, created: true }
}

/** Re-points an existing entity at a series record (the bulk link helper). */
export async function linkEntityToSeries(entityId: number, seriesId: number | null, actor: string): Promise<boolean> {
  const { updateEntity } = await import("./queries")
  const updated = await updateEntity(entityId, { siteSeriesId: seriesId }, actor)
  return Boolean(updated)
}

export { getEntityById }
