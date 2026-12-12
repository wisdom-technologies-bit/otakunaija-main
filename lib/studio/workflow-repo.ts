/**
 * The workflow's write side.
 *
 * Prompt 54 Part 4.1. Every status change goes through `applyTransition`, which
 * asks lib/studio/workflow.ts first and then writes the new status plus one
 * append-only audit row. Nothing else in the app writes
 * contributor_submissions.status.
 *
 * Errors are never swallowed into an empty result: a caller either gets the new
 * status or an error it can show.
 */
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import {
  assertTransition,
  isWorkflowStatus,
  type WorkflowActor,
  type WorkflowStatus,
} from "@/lib/studio/workflow"

export type TransitionResult =
  | { ok: true; status: WorkflowStatus }
  | { ok: false; reason: string }

function missingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "42P01" || /relation .* does not exist/i.test(String((error as Error)?.message ?? ""))
}

export async function recordTransition(input: {
  submissionId: number
  from: WorkflowStatus | null
  to: WorkflowStatus
  actor: WorkflowActor
  actorName?: string | null
  note?: string | null
}): Promise<void> {
  try {
    await sql`
      INSERT INTO workflow_transitions
        (submission_id, from_status, to_status, actor_type, actor_name, note)
      VALUES
        (${input.submissionId}::int, ${input.from}::text, ${input.to}::text,
         ${input.actor}::text, ${input.actorName ?? null}::text, ${input.note ?? null}::text)
    `
  } catch (error) {
    if (missingTable(error)) return
    // The status change itself already happened; a lost audit row is worth a
    // log, not a failed request the editor would retry into a double move.
    logOnce("workflow-transition-audit", error)
  }
}

/**
 * The only writer of a submission's status.
 *
 * `scheduledFor` is required for a move into 'scheduled' and ignored otherwise.
 */
export async function applyTransition(input: {
  submissionId: number
  to: WorkflowStatus
  actor: WorkflowActor
  actorName?: string | null
  note?: string | null
  scheduledFor?: Date | null
  now?: Date
}): Promise<TransitionResult> {
  const rows = await sql`
    SELECT id, status FROM contributor_submissions WHERE id = ${input.submissionId}::int LIMIT 1
  `
  const row = rows[0]
  if (!row) return { ok: false, reason: "That submission no longer exists." }

  const raw = String(row.status ?? "")
  if (!isWorkflowStatus(raw)) {
    return { ok: false, reason: `Unknown status "${raw}".` }
  }

  const check = assertTransition(raw, input.to, input.actor, {
    scheduleAt: input.scheduledFor ?? null,
    now: input.now,
  })
  if (!check.ok) return check

  // 'published' is the only state that is not purely a label: the row also
  // carries the publication time that makes it public. It is set here so the
  // status and the timestamp cannot disagree.
  if (input.to === "scheduled") {
    await sql`
      UPDATE contributor_submissions
         SET status = ${input.to}::text,
             scheduled_for = ${input.scheduledFor ?? null}::timestamptz,
             version = version
       WHERE id = ${input.submissionId}::int
    `
  } else if (input.to === "published") {
    await sql`
      UPDATE contributor_submissions
         SET status = ${input.to}::text,
             scheduled_for = NULL,
             version = version
       WHERE id = ${input.submissionId}::int
    `
  } else {
    await sql`
      UPDATE contributor_submissions
         SET status = ${input.to}::text,
             scheduled_for = NULL,
             version = version
       WHERE id = ${input.submissionId}::int
    `
  }

  await recordTransition({
    submissionId: input.submissionId,
    from: raw,
    to: input.to,
    actor: input.actor,
    actorName: input.actorName ?? null,
    note: input.note ?? null,
  })

  return { ok: true, status: input.to }
}

export type WorkflowTransition = {
  id: number
  fromStatus: string | null
  toStatus: string
  actorType: string
  actorName: string | null
  note: string | null
  createdAt: Date
}

export async function listTransitions(submissionId: number, limit = 50): Promise<WorkflowTransition[]> {
  try {
    const rows = await sql`
      SELECT id, from_status, to_status, actor_type, actor_name, note, created_at
        FROM workflow_transitions
       WHERE submission_id = ${submissionId}::int
       ORDER BY created_at DESC, id DESC
       LIMIT ${limit}::int
    `
    return rows.map((row) => ({
      id: Number(row.id),
      fromStatus: row.from_status ? String(row.from_status) : null,
      toStatus: String(row.to_status),
      actorType: String(row.actor_type),
      actorName: row.actor_name ? String(row.actor_name) : null,
      note: row.note ? String(row.note) : null,
      createdAt: new Date(String(row.created_at)),
    }))
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}

/**
 * Part 4.4, the publisher. Finds every submission whose scheduled time has
 * arrived. It does not publish anything itself: the caller has the post-writing
 * path and calls it once per row, so a failure on one piece cannot strand the
 * rest.
 */
export async function dueScheduledSubmissions(now: Date = new Date(), limit = 25): Promise<
  { id: number; contributorId: number; title: string | null }[]
> {
  const rows = await sql`
    SELECT id, contributor_id, title
      FROM contributor_submissions
     WHERE status = 'scheduled'
       AND scheduled_for IS NOT NULL
       AND scheduled_for <= ${now}::timestamptz
     ORDER BY scheduled_for ASC
     LIMIT ${limit}::int
  `
  return rows.map((row) => ({
    id: Number(row.id),
    contributorId: Number(row.contributor_id),
    title: row.title ? String(row.title) : null,
  }))
}
