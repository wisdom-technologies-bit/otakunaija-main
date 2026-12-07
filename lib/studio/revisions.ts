/**
 * Content revisions: the safety net behind the studio editor.
 *
 * Every save writes a row to `content_revisions` (docs/sql/studio-51.sql), so a
 * writer who deletes a paragraph on a phone at 2am can get it back, and an
 * editor can see what changed between the version they read and the version in
 * front of them.
 *
 * Two rules matter:
 *  - autosave checkpoints are cheap and prunable; explicit saves, submits and
 *    editor actions are never pruned
 *  - a write never fails the save it is recording: if the table is missing
 *    (SQL not yet run) the editor still saves, it just has no history yet
 */
import { sql } from "@/lib/db"
import { studioFeatures } from "./features"
import { diffLines, diffSummary, isUnchanged } from "@/lib/contributors/diff"

export type RevisionReason =
  | "autosave_checkpoint"
  | "manual_save"
  | "submit"
  | "changes_requested"
  | "approve"
  | "admin_edit"
  | "restore"

export type RevisionRow = {
  id: string
  entity_type: "submission" | "post"
  entity_id: number
  version: number
  title: string | null
  excerpt: string | null
  content_md: string | null
  content_json?: unknown
  word_count: number | null
  reason: RevisionReason
  created_at: string
}

export type RevisionSummary = {
  id: string
  version: number
  reason: RevisionReason
  wordCount: number | null
  createdAt: string
  title: string | null
  added: number
  removed: number
  unchanged: boolean
}

/** Human labels, kept here so the panel and the emails cannot drift apart. */
export const REVISION_LABELS: Record<RevisionReason, string> = {
  autosave_checkpoint: "Autosave",
  manual_save: "Saved",
  submit: "Submitted",
  changes_requested: "Changes requested",
  approve: "Approved",
  admin_edit: "Editor edit",
  restore: "Restored",
}

const MAX_AUTOSAVE_PER_ENTITY = 20
const AUTOSAVE_MAX_AGE_DAYS = 30

/**
 * Records one revision.
 *
 * Returns false instead of throwing: losing history is bad, losing the save is
 * worse.
 */
export async function recordRevision(input: {
  entityType: "submission" | "post"
  entityId: number
  contributorId?: number | null
  editorEmail?: string | null
  version: number
  title: string | null
  excerpt: string | null
  contentJson: unknown
  contentMd: string
  wordCount: number | null
  reason: RevisionReason
}): Promise<boolean> {
  const features = await studioFeatures()
  if (!features.revisions) return false

  // An autosave that changed nothing is noise: skip it.
  if (input.reason === "autosave_checkpoint") {
    const last = await latestRevision(input.entityType, input.entityId)
    if (last && isUnchanged(last.content_md ?? "", input.contentMd)) return false
  }

  try {
    await sql`
      INSERT INTO content_revisions (
        entity_type, entity_id, contributor_id, editor_email, version,
        title, excerpt, content_json, content_md, word_count, reason
      ) VALUES (
        ${input.entityType}, ${input.entityId}, ${input.contributorId ?? null}, ${input.editorEmail ?? null},
        ${input.version}, ${input.title}, ${input.excerpt},
        ${JSON.stringify(input.contentJson)}::jsonb, ${input.contentMd},
        ${input.wordCount}, ${input.reason}
      )
    `
    if (input.reason === "autosave_checkpoint") {
      void pruneAutosaveRevisions(input.entityType, input.entityId).catch(() => {})
    }
    return true
  } catch {
    return false
  }
}

async function latestRevision(entityType: string, entityId: number): Promise<RevisionRow | null> {
  try {
    const rows = (await sql`
      SELECT * FROM content_revisions
       WHERE entity_type = ${entityType} AND entity_id = ${entityId}
       ORDER BY created_at DESC, id DESC
       LIMIT 1
    `) as unknown as RevisionRow[]
    return rows[0] ?? null
  } catch {
    return null
  }
}

/**
 * The panel's read: the last `limit` revisions, each compared with the text the
 * editor is showing now, so "what did I lose" is one number away.
 */
export async function listRevisionSummaries(
  entityType: "submission" | "post",
  entityId: number,
  currentMd: string,
  limit = 20,
): Promise<RevisionSummary[]> {
  const features = await studioFeatures()
  if (!features.revisions) return []
  try {
    const rows = (await sql`
      SELECT id, entity_type, entity_id, version, title, excerpt, content_md, word_count, reason, created_at
        FROM content_revisions
       WHERE entity_type = ${entityType} AND entity_id = ${entityId}
       ORDER BY created_at DESC, id DESC
       LIMIT ${limit}
    `) as unknown as RevisionRow[]

    return rows.map((row) => {
      const before = row.content_md ?? ""
      const rowsDiff = diffLines(before, currentMd)
      const summary = diffSummary(rowsDiff)
      return {
        id: String(row.id),
        version: row.version,
        reason: row.reason,
        wordCount: row.word_count,
        createdAt: row.created_at,
        title: row.title,
        added: summary.added,
        removed: summary.removed,
        unchanged: isUnchanged(before, currentMd),
      }
    })
  } catch {
    return []
  }
}

/** One revision, scoped to its entity so a guessed id cannot read another draft. */
export async function getRevision(
  revisionId: string,
  entityType: "submission" | "post",
  entityId: number,
): Promise<RevisionRow | null> {
  if (!/^\d+$/.test(revisionId)) return null
  const features = await studioFeatures()
  if (!features.revisions) return null
  try {
    const rows = (await sql`
      SELECT * FROM content_revisions
       WHERE id = ${revisionId}::bigint
         AND entity_type = ${entityType}
         AND entity_id = ${entityId}
       LIMIT 1
    `) as unknown as RevisionRow[]
    return rows[0] ?? null
  } catch {
    return null
  }
}

/**
 * Keeps autosave checkpoints bounded: the newest N per entity, and nothing
 * older than 30 days. Explicit saves are untouched.
 */
export async function pruneAutosaveRevisions(
  entityType: "submission" | "post",
  entityId: number,
): Promise<number> {
  try {
    const rows = (await sql`
      WITH doomed AS (
        SELECT id FROM content_revisions
         WHERE entity_type = ${entityType}
           AND entity_id = ${entityId}
           AND reason = 'autosave_checkpoint'
         ORDER BY created_at DESC, id DESC
        OFFSET ${MAX_AUTOSAVE_PER_ENTITY}
      ), aged AS (
        SELECT id FROM content_revisions
         WHERE reason = 'autosave_checkpoint'
           AND created_at < now() - ${`${AUTOSAVE_MAX_AGE_DAYS} days`}::interval
      )
      DELETE FROM content_revisions
       WHERE id IN (SELECT id FROM doomed UNION SELECT id FROM aged)
      RETURNING id
    `) as unknown as { id: string }[]
    return rows.length
  } catch {
    return 0
  }
}
