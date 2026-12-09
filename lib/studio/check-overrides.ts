/**
 * An admin publishing past a blocking check.
 *
 * A contributor is stopped by a blocking finding. An admin is not: an editor
 * sometimes knows why a rule does not apply, and the alternative (editing the
 * rule, or publishing through another door) is worse. What an admin may NOT do
 * is override silently, so every override is recorded with the reason, the
 * findings it covered and who did it.
 *
 * Degrades like the rest of the studio: without docs/sql/entities-53.sql the
 * record is skipped and publishing still works, because losing the audit row
 * must not cost an editor their publish.
 */
import { sql } from "@/lib/db"
import type { Finding } from "@/lib/studio/checks"

export type CheckOverride = {
  postId: number | null
  submissionId: number | null
  actor: string
  reason: string
  findings: Finding[]
}

/** `42P01` is "undefined_table": the SQL has not been run yet. */
function isMissingTable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "42P01"
}

/** The shortest reason worth recording. "ok" is not a reason. */
export const MIN_OVERRIDE_REASON = 10

export function validOverrideReason(reason: unknown): string | null {
  if (typeof reason !== "string") return null
  const trimmed = reason.replace(/\s+/g, " ").trim()
  if (trimmed.length < MIN_OVERRIDE_REASON) return null
  return trimmed.slice(0, 500)
}

export async function recordCheckOverride(input: CheckOverride): Promise<boolean> {
  try {
    await sql`
      INSERT INTO studio_check_overrides (post_id, submission_id, actor, reason, findings)
      VALUES (${input.postId}, ${input.submissionId}, ${input.actor}, ${input.reason},
              ${JSON.stringify(input.findings.map((finding) => ({ id: finding.id, severity: finding.severity, message: finding.message })))}::jsonb)
    `
    return true
  } catch (error) {
    if (isMissingTable(error)) return false
    // An audit row that fails must not block the publish it describes.
    return false
  }
}

/** Newest first, for the admin post page. `null` means the table is missing. */
export async function listCheckOverrides(
  postId: number,
): Promise<{ id: number; actor: string; reason: string; createdAt: string; findings: { id?: string; message?: string }[] }[] | null> {
  try {
    const rows = (await sql`
      SELECT id, actor, reason, findings, created_at
        FROM studio_check_overrides
       WHERE post_id = ${postId}
       ORDER BY created_at DESC
       LIMIT 20
    `) as Record<string, unknown>[]
    return rows.map((row) => ({
      id: Number(row.id),
      actor: String(row.actor ?? ""),
      reason: String(row.reason ?? ""),
      createdAt: String(row.created_at),
      findings: Array.isArray(row.findings) ? (row.findings as { id?: string; message?: string }[]) : [],
    }))
  } catch (error) {
    if (isMissingTable(error)) return null
    return null
  }
}
