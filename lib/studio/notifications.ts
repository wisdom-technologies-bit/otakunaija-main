/**
 * In-app notifications.
 *
 * They are additive: the email notifications from Phase 1 keep working exactly
 * as before, and this only writes a row the studio can list. If
 * docs/sql/studio-51.sql has not been run yet, every call is a silent no-op
 * (feature detection) so a deploy-before-migration cannot break a submission.
 */
import { sql } from "@/lib/db"
import { studioFeatures } from "./features"
import type { NotificationKind } from "./constants"

export type NotifyInput = {
  contributorId: number
  kind: NotificationKind
  title: string
  body?: string | null
  href?: string | null
}

export async function notifyContributor(input: NotifyInput): Promise<void> {
  const features = await studioFeatures()
  if (!features.notifications) return
  try {
    await sql`
      INSERT INTO contributor_notifications (contributor_id, kind, title, body, href)
      VALUES (${input.contributorId}, ${input.kind}, ${input.title.slice(0, 160)},
              ${input.body ? input.body.slice(0, 600) : null}, ${input.href ?? null})
    `
  } catch {
    // A notification must never fail the action that caused it.
  }
}

/** Used when CONTRIBUTOR_TERMS_VERSION changes: everyone is asked to re-accept. */
export async function notifyTermsChanged(version: string): Promise<number> {
  const features = await studioFeatures()
  if (!features.notifications) return 0
  try {
    const rows = (await sql`
      INSERT INTO contributor_notifications (contributor_id, kind, title, body, href)
      SELECT id, 'terms_changed', 'The contributor terms changed',
             ${`Please read and accept version ${version} to keep submitting articles.`},
             '/contributors/terms'
        FROM contributors
       WHERE status = 'active'
         AND (terms_version IS DISTINCT FROM ${version})
      RETURNING id
    `) as { id: number }[]
    return rows.length
  } catch {
    return 0
  }
}
