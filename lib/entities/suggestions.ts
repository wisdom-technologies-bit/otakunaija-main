/**
 * Contributor entity suggestions.
 *
 * A contributor can only ever see their own pending suggestion (plus every
 * active entity). Five a day, counted from the rows themselves so a restart or a
 * second instance cannot reset the allowance.
 */
import { sql } from "@/lib/db"
import { createEntity, entitiesAvailable, getEntityById, pendingSuggestionsToday } from "./queries"
import type { Entity, EntityType } from "./types"

export const SUGGESTIONS_PER_DAY = 5

/** Contributors may not create these directly; they suggest and an admin decides. */
export const CONTRIBUTOR_SUGGESTIBLE_TYPES: EntityType[] = [
  "anime",
  "manga",
  "person",
  "studio",
  "character",
  "company",
  "event",
  "topic",
]

export type SuggestionOutcome =
  | { ok: true; entity: Entity }
  | { ok: false; error: string; quota?: boolean }

export async function suggestEntity(input: {
  contributorId: number
  type: EntityType
  name: string
  anilistUrl?: string | null
  note?: string | null
}): Promise<SuggestionOutcome> {
  if (!(await entitiesAvailable())) {
    return { ok: false, error: "Suggestions open once the database update is applied." }
  }
  const name = input.name.trim().slice(0, 200)
  if (name.length < 2) return { ok: false, error: "Give the entity a name." }
  if (!CONTRIBUTOR_SUGGESTIBLE_TYPES.includes(input.type)) {
    return { ok: false, error: "That kind of entity cannot be suggested." }
  }

  const used = await pendingSuggestionsToday(input.contributorId)
  if (used >= SUGGESTIONS_PER_DAY) {
    return { ok: false, error: `You can suggest ${SUGGESTIONS_PER_DAY} new entities a day. Try again tomorrow.`, quota: true }
  }

  // The note and the AniList link are stored in facts so the admin queue can
  // show them without another column.
  const facts: Record<string, unknown> = {}
  if (input.note?.trim()) facts.suggestion_note = input.note.trim().slice(0, 400)
  if (input.anilistUrl?.trim()) facts.suggestion_anilist = input.anilistUrl.trim().slice(0, 300)

  const entity = await createEntity(
    {
      type: input.type,
      name,
      summary: null,
      facts: facts as Entity["facts"],
      status: "pending",
      createdByType: "contributor",
      createdBy: String(input.contributorId),
    },
    `contributor:${input.contributorId}`,
  )
  if (!entity) return { ok: false, error: "The suggestion could not be saved." }
  return { ok: true, entity }
}

export type DecisionOutcome = { ok: boolean; error?: string }

/** Approves a suggestion: it becomes a normal active entity and its mentions go live. */
export async function approveSuggestion(entityId: number, actor: string): Promise<DecisionOutcome> {
  if (!(await entitiesAvailable())) return { ok: false, error: "The entity tables are not installed." }
  const entity = await getEntityById(entityId)
  if (!entity) return { ok: false, error: "That suggestion no longer exists." }
  if (entity.status !== "pending") return { ok: false, error: "That suggestion was already decided." }

  const rows = (await sql`
    UPDATE entities SET status = 'active', updated_at = now()
     WHERE id = ${entityId} AND status = 'pending'
    RETURNING id
  `) as { id: number }[]
  if (!rows[0]) return { ok: false, error: "That suggestion was already decided." }

  await sql`
    INSERT INTO entity_edits (entity_id, actor, action, diff)
    VALUES (${entityId}, ${actor}, 'approve', '{}'::jsonb)
  `
  await notifyProposer(entity, "Entity approved", `"${entity.name}" is now live on the site.`)
  return { ok: true }
}

/** Rejects a suggestion with a reason, and tells the contributor why. */
export async function rejectSuggestion(entityId: number, reason: string, actor: string): Promise<DecisionOutcome> {
  if (!(await entitiesAvailable())) return { ok: false, error: "The entity tables are not installed." }
  const entity = await getEntityById(entityId)
  if (!entity) return { ok: false, error: "That suggestion no longer exists." }
  if (entity.status !== "pending") return { ok: false, error: "That suggestion was already decided." }

  const cleanReason = reason.trim().slice(0, 500) || "No reason given."
  await sql`
    INSERT INTO entity_edits (entity_id, actor, action, diff)
    VALUES (${entityId}, ${actor}, 'reject', ${JSON.stringify({ reason: cleanReason })}::jsonb)
  `
  await sql`DELETE FROM entities WHERE id = ${entityId} AND status = 'pending'`
  await notifyProposer(entity, "Entity suggestion not accepted", cleanReason)
  return { ok: true }
}

async function notifyProposer(entity: Entity, title: string, body: string): Promise<void> {
  if (entity.createdByType !== "contributor" || !entity.createdBy) return
  const contributorId = Number(entity.createdBy)
  if (!Number.isInteger(contributorId) || contributorId <= 0) return
  try {
    await sql`
      INSERT INTO contributor_notifications (contributor_id, kind, title, body, href)
      VALUES (${contributorId}, 'entity', ${title.slice(0, 160)}, ${body.slice(0, 500)}, '/contributor')
    `
  } catch {
    // A missing notifications table must not fail the decision.
  }
}
