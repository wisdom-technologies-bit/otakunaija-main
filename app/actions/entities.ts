"use server"

/**
 * Entity actions.
 *
 * Admin actions re-check the admin session. The contributor action checks the
 * contributor session and applies the daily suggestion limit server-side. No
 * action trusts an id from the form without loading the row first.
 */

import { revalidatePath } from "next/cache"
import { getContributor, requireAdminSession, requireContributorForAction } from "@/lib/contributors/session"
import {
  createEntity,
  deleteEntity,
  entitiesAvailable,
  getEntityById,
  hideEntity,
  mergeEntities,
  updateEntity,
  entityPaths,
} from "@/lib/entities/queries"
import { importFromAniList, linkEntityToSeries } from "@/lib/entities/import"
import { approveSuggestion, rejectSuggestion, suggestEntity } from "@/lib/entities/suggestions"
import { searchAniList, type AniListKind, type AniListOutcome } from "@/lib/entities/anilist"
import type { EntityFacts, EntityType } from "@/lib/entities/types"
import { isEntityType } from "@/lib/entities/types"

function refresh(entity?: { type: string; slug: string } | null) {
  revalidatePath("/admin/entities")
  revalidatePath("/topics")
  if (entity) for (const path of entityPaths(entity as never)) revalidatePath(path)
}

function parseFacts(raw: string | null): EntityFacts {
  if (!raw) return {}
  try {
    const parsed = JSON.parse(raw)
    return typeof parsed === "object" && parsed !== null ? (parsed as EntityFacts) : {}
  } catch {
    return {}
  }
}

function parseAliases(raw: string | null): string[] {
  if (!raw) return []
  return raw
    .split(/[,\n]/)
    .map((value) => value.trim())
    .filter(Boolean)
    .slice(0, 10)
}

export type EntityActionState = { ok: boolean; message: string; id?: number }

export async function saveEntityAction(_prev: unknown, formData: FormData): Promise<EntityActionState> {
  const admin = await requireAdminSession()
  if (!(await entitiesAvailable())) {
    return { ok: false, message: "The entity tables are not installed. Run docs/sql/entities-53.sql." }
  }

  const id = Number(formData.get("id") ?? 0)
  const type = String(formData.get("type") ?? "")
  if (!isEntityType(type)) return { ok: false, message: "Choose a type." }
  const name = String(formData.get("name") ?? "").trim()
  if (name.length < 2) return { ok: false, message: "Give the entity a name." }

  const summary = String(formData.get("summary") ?? "").trim()
  if (summary.length > 300) return { ok: false, message: "The summary must be 300 characters or fewer." }

  const imageUrl = String(formData.get("imageUrl") ?? "").trim() || null
  const imageAlt = String(formData.get("imageAlt") ?? "").trim() || null
  const imageCredit = String(formData.get("imageCredit") ?? "").trim() || null
  if (imageUrl && !imageAlt) return { ok: false, message: "Alt text is required for an entity image." }
  if (imageUrl && !imageCredit) return { ok: false, message: "Credit is required for an entity image." }

  const payload = {
    type,
    name,
    nativeName: String(formData.get("nativeName") ?? "").trim() || null,
    aliases: parseAliases(String(formData.get("aliases") ?? "")),
    summary: summary || null,
    bodyMd: String(formData.get("bodyMd") ?? "").trim() || null,
    imageUrl,
    imagePublicId: String(formData.get("imagePublicId") ?? "").trim() || null,
    imageAlt,
    imageCredit,
    facts: parseFacts(String(formData.get("facts") ?? "")),
    siteSeriesId: Number(formData.get("siteSeriesId") ?? 0) > 0 ? Number(formData.get("siteSeriesId")) : null,
    slug: String(formData.get("slug") ?? "").trim() || undefined,
  }

  const entity = id > 0 ? await updateEntity(id, payload, admin.email) : await createEntity(payload, admin.email)
  if (!entity) return { ok: false, message: "The entity could not be saved." }

  refresh(entity)
  return { ok: true, message: id > 0 ? "Saved." : "Created.", id: entity.id }
}

export async function mergeEntityAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const fromId = Number(formData.get("fromId") ?? 0)
  const intoId = Number(formData.get("intoId") ?? 0)
  const from = await getEntityById(fromId)
  await mergeEntities(fromId, intoId, admin.email)
  refresh(from)
  revalidatePath(`/admin/entities/${fromId}`)
}

export async function toggleEntityHiddenAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const hidden = formData.get("hidden") === "1"
  const entity = await getEntityById(id)
  if (!entity) return
  await hideEntity(id, hidden, admin.email)
  refresh(entity)
}

export async function deleteEntityAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const entity = await getEntityById(id)
  if (!entity) return
  await deleteEntity(id, admin.email)
  refresh(entity)
}

export async function importAniListAction(_prev: unknown, formData: FormData): Promise<EntityActionState> {
  const admin = await requireAdminSession()
  const kind = String(formData.get("kind") ?? "") as AniListKind
  const anilistId = Number(formData.get("anilistId") ?? 0)
  const payloadRaw = String(formData.get("payload") ?? "")
  if (!["anime", "manga", "character", "staff", "studio"].includes(kind)) {
    return { ok: false, message: "Unknown kind." }
  }
  if (!Number.isInteger(anilistId) || anilistId <= 0) return { ok: false, message: "Pick a result first." }

  let result
  try {
    result = JSON.parse(payloadRaw)
  } catch {
    return { ok: false, message: "That result could not be read. Search again." }
  }
  if (!result || Number(result.anilistId) !== anilistId) {
    return { ok: false, message: "That result could not be read. Search again." }
  }

  const outcome = await importFromAniList(result, admin.email)
  if (!outcome.ok) return { ok: false, message: outcome.error, id: outcome.existingId }
  refresh(outcome.entity)
  return { ok: true, message: `Added "${outcome.entity.name}". Write its summary next.`, id: outcome.entity.id }
}

export async function linkSeriesAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const entityId = Number(formData.get("entityId") ?? 0)
  const seriesId = Number(formData.get("seriesId") ?? 0)
  const entity = await getEntityById(entityId)
  if (!entity) return
  await linkEntityToSeries(entityId, seriesId > 0 ? seriesId : null, admin.email)
  refresh(entity)
}

export async function approveSuggestionAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const entity = await getEntityById(id)
  await approveSuggestion(id, admin.email)
  refresh(entity)
}

export async function rejectSuggestionAction(formData: FormData): Promise<void> {
  const admin = await requireAdminSession()
  const id = Number(formData.get("id") ?? 0)
  const reason = String(formData.get("reason") ?? "")
  const entity = await getEntityById(id)
  await rejectSuggestion(id, reason, admin.email)
  refresh(entity)
}

/** Contributor: suggest a new entity. Returns the pending entity's id. */
export async function suggestEntityAction(input: {
  type: string
  name: string
  anilistUrl?: string
  note?: string
}): Promise<{ ok: boolean; message: string; id?: number }> {
  const contributor = await requireContributorForAction()
  if (!isEntityType(input.type)) return { ok: false, message: "Choose a type." }
  const outcome = await suggestEntity({
    contributorId: contributor.id,
    type: input.type as EntityType,
    name: input.name,
    anilistUrl: input.anilistUrl ?? null,
    note: input.note ?? null,
  })
  if (!outcome.ok) return { ok: false, message: outcome.error }
  revalidatePath("/contributor")
  return { ok: true, message: "Sent to the editors. You can use it in this draft while you wait.", id: outcome.entity.id }
}

/**
 * AniList search for the picker and the admin importer.
 *
 * Rate limited inside lib/entities/anilist.ts, and it reports busy explicitly:
 * a throttled or failed search never comes back as "no results".
 */
export async function searchAniListAction(kind: string, query: string): Promise<AniListOutcome> {
  const contributor = await getContributor()
  const admin = contributor ? null : await requireAdminSession().catch(() => null)
  if (!contributor && !admin) return { ok: false, busy: false, message: "Sign in to search AniList." }
  if (!["anime", "manga", "character", "staff", "studio"].includes(kind)) {
    return { ok: false, busy: false, message: "Unknown kind." }
  }
  return searchAniList(kind as AniListKind, query)
}

/**
 * Import one AniList result, callable from the mention picker so an admin can
 * create an entity without leaving the article (0B.3).
 */
export async function importAniListResultAction(
  result: unknown,
): Promise<{ ok: boolean; message: string; id?: number; name?: string }> {
  const admin = await requireAdminSession()
  const payload = result as { anilistId?: number; kind?: string; title?: string } | null
  if (!payload || !Number.isInteger(payload.anilistId)) return { ok: false, message: "That result could not be read." }
  const outcome = await importFromAniList(payload as never, admin.email)
  if (!outcome.ok) return { ok: false, message: outcome.error, id: outcome.existingId }
  refresh(outcome.entity)
  return { ok: true, message: `Added "${outcome.entity.name}".`, id: outcome.entity.id, name: outcome.entity.name }
}
