/**
 * Broadcast email: the optional email copy of an editor's note to writers.
 *
 * Prompt 54 Part 1.3. Before this a broadcast appeared on the contributor
 * dashboard and nowhere else, so a writer who had not signed in for a week never
 * saw it.
 *
 * It is deliberately NOT the newsletter. The newsletter has its own queue, its
 * own daily cap and its own approval flow, and nothing here touches it. This
 * sends through the SAME transactional helper that delivers sign-in links and
 * review mail (lib/contributors/email.ts), one recipient per send, to an address
 * that comes from the contributor row and never from a request.
 *
 * Delivery is queued and throttled: the admin chooses "dashboard only" or
 * "dashboard + email", every active contributor gets one row, and the queue is
 * drained a few at a time by the publish-due cron (which already runs every
 * minute). Each row gets ONE retry, and the log records delivered/failed counts.
 *
 * Suspended and banned accounts are never emailed. They are recorded as
 * 'skipped', so the log explains the gap rather than hiding it.
 */

import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { newsletterConfig } from "@/lib/newsletter/config"
import { sendBroadcastEmail } from "./email"

export type BroadcastDelivery = "dashboard" | "dashboard_email"

function missingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "42P01" || /relation .* does not exist/i.test(String((error as Error)?.message ?? ""))
}

/** How many emails one drain pass may send. Configurable, default 20/minute. */
export function broadcastEmailsPerMinute(env: NodeJS.ProcessEnv = process.env): number {
  const raw = Number(env.BROADCAST_EMAILS_PER_MINUTE ?? "")
  if (!Number.isFinite(raw) || raw <= 0) return 20
  return Math.min(Math.trunc(raw), 200)
}

export type QueueResult = { ok: boolean; queued: number; skipped: number; reason?: string }

/**
 * Queue one email per eligible contributor for a broadcast.
 *
 * Eligible means: status 'active' (never suspended or banned), and an email on
 * the row. Suspended accounts are counted as skipped so the log is honest.
 */
export async function queueBroadcastEmails(broadcastId: number): Promise<QueueResult> {
  try {
    const rows = (await sql`
      WITH eligible AS (
        SELECT c.id, c.email
          FROM contributors c
         WHERE c.status = 'active'
           AND c.email IS NOT NULL
           AND char_length(c.email) > 3
      ), inserted AS (
        INSERT INTO broadcast_email_queue (broadcast_id, contributor_id, email)
        SELECT ${broadcastId}::int, e.id, e.email
          FROM eligible e
        ON CONFLICT (broadcast_id, contributor_id) DO NOTHING
        RETURNING id
      ), counted AS (
        SELECT (SELECT count(*) FROM inserted)::int AS queued,
               (SELECT count(*) FROM contributors
                 WHERE status <> 'active' AND email IS NOT NULL)::int AS skipped
      ), log_row AS (
        INSERT INTO broadcast_email_log (broadcast_id, queued, skipped)
        SELECT ${broadcastId}::int, queued, skipped FROM counted
        ON CONFLICT (broadcast_id) DO UPDATE
          SET queued = broadcast_email_log.queued + EXCLUDED.queued,
              skipped = broadcast_email_log.skipped + EXCLUDED.skipped
        RETURNING queued, skipped
      )
      SELECT queued, skipped FROM log_row
    `) as { queued: number; skipped: number }[]
    return { ok: true, queued: Number(rows[0]?.queued ?? 0), skipped: Number(rows[0]?.skipped ?? 0) }
  } catch (error) {
    if (missingTable(error)) return { ok: false, queued: 0, skipped: 0, reason: "unavailable" }
    logOnce("broadcast-queue", error)
    return { ok: false, queued: 0, skipped: 0, reason: "failed" }
  }
}

export type DrainResult = { sent: number; failed: number; retried: number; skipped: boolean }

/**
 * Send up to `limit` queued emails.
 *
 * One retry: a row that fails with attempts < 1 goes back to 'queued' and is
 * picked up on the next pass; a row that fails again becomes 'failed' with its
 * reason recorded. Nothing is sent twice: the row is marked before the next one
 * is read, and the whole pass is bounded.
 */
export async function drainBroadcastQueue(limit = broadcastEmailsPerMinute()): Promise<DrainResult> {
  if (!newsletterConfig().brevoApiKey) {
    // No Brevo key: leave the queue alone rather than burning the retries.
    return { sent: 0, failed: 0, retried: 0, skipped: true }
  }

  let sent = 0
  let failed = 0
  let retried = 0

  try {
    const due = (await sql`
      SELECT q.id, q.broadcast_id, q.email, q.attempts, b.title, b.body_md, b.level
        FROM broadcast_email_queue q
        JOIN contributor_broadcasts b ON b.id = q.broadcast_id
       WHERE q.status = 'queued'
       ORDER BY q.created_at ASC
       LIMIT ${Math.min(Math.max(limit, 1), 200)}::int
    `) as unknown as {
      id: number
      broadcast_id: number
      email: string
      attempts: number
      title: string
      body_md: string
      level: string
    }[]

    for (const row of due) {
      const result = await sendBroadcastEmail({
        to: row.email,
        title: row.title,
        body: row.body_md,
        level: row.level,
        siteUrl: newsletterConfig().siteUrl,
      })

      if (result.ok) {
        sent += 1
        await sql`
          UPDATE broadcast_email_queue SET status = 'sent', sent_at = now(), attempts = attempts + 1
           WHERE id = ${row.id}::bigint
        `
        await sql`UPDATE broadcast_email_log SET delivered = delivered + 1 WHERE broadcast_id = ${row.broadcast_id}::int`
        continue
      }

      if (result.skipped) {
        // No provider configured mid-pass: stop, leave rows queued.
        return { sent, failed, retried, skipped: true }
      }

      const attempts = Number(row.attempts) + 1
      if (attempts <= 1) {
        retried += 1
        await sql`
          UPDATE broadcast_email_queue
             SET attempts = ${attempts}::int, last_error = ${String(result.reason ?? "send failed").slice(0, 500)}::text
           WHERE id = ${row.id}::bigint
        `
      } else {
        failed += 1
        await sql`
          UPDATE broadcast_email_queue
             SET status = 'failed', attempts = ${attempts}::int,
                 last_error = ${String(result.reason ?? "send failed").slice(0, 500)}::text
           WHERE id = ${row.id}::bigint
        `
        await sql`UPDATE broadcast_email_log SET failed = failed + 1 WHERE broadcast_id = ${row.broadcast_id}::int`
      }
    }

    // Close the log when nothing is left queued.
    await sql`
      UPDATE broadcast_email_log l
         SET finished_at = now()
       WHERE l.finished_at IS NULL
         AND NOT EXISTS (
           SELECT 1 FROM broadcast_email_queue q
            WHERE q.broadcast_id = l.broadcast_id AND q.status = 'queued'
         )
    `
  } catch (error) {
    if (missingTable(error)) return { sent, failed, retried, skipped: true }
    logOnce("broadcast-drain", error)
  }

  return { sent, failed, retried, skipped: false }
}

export type BroadcastLog = {
  broadcastId: number
  title: string
  delivery: BroadcastDelivery
  queued: number
  delivered: number
  failed: number
  skipped: number
  startedAt: Date | null
  finishedAt: Date | null
}

/** The send log the admin screen reads. */
export async function broadcastEmailLog(limit = 20): Promise<BroadcastLog[]> {
  try {
    const rows = (await sql`
      SELECT l.broadcast_id, b.title, b.email_delivery, l.queued, l.delivered, l.failed, l.skipped,
             l.started_at, l.finished_at
        FROM broadcast_email_log l
        JOIN contributor_broadcasts b ON b.id = l.broadcast_id
       ORDER BY l.started_at DESC
       LIMIT ${Math.min(Math.max(limit, 1), 100)}::int
    `) as unknown as Record<string, unknown>[]
    return rows.map((row) => ({
      broadcastId: Number(row.broadcast_id),
      title: String(row.title),
      delivery: String(row.email_delivery) as BroadcastDelivery,
      queued: Number(row.queued),
      delivered: Number(row.delivered),
      failed: Number(row.failed),
      skipped: Number(row.skipped),
      startedAt: row.started_at ? new Date(String(row.started_at)) : null,
      finishedAt: row.finished_at ? new Date(String(row.finished_at)) : null,
    }))
  } catch (error) {
    if (missingTable(error)) return []
    throw error
  }
}
