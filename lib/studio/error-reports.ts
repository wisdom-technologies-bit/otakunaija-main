/**
 * "Report an error" — the reader's one line back to the desk.
 *
 * Prompt 54 Part 3.3. Plain text only, capped, rate limited by ip_hash, never
 * shown publicly, and nothing here publishes anything on its own: an accepted
 * report becomes a correction only when an editor writes one.
 *
 * The table is `error_reports`; every read is feature-detected so a deploy that
 * lands before docs/sql/reader-54.sql shows an empty inbox, not a 500.
 */
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"

export type ErrorReportStatus = "new" | "accepted" | "rejected" | "duplicate"

export const ERROR_REPORT_STATUSES: ErrorReportStatus[] = ["new", "accepted", "rejected", "duplicate"]

export const REPORT_MESSAGE_MAX = 1000
export const REPORT_QUOTE_MAX = 500

export type ErrorReport = {
  id: number
  postId: number | null
  postSlug: string
  quote: string | null
  message: string
  contact: string | null
  pageUrl: string | null
  status: ErrorReportStatus
  handledBy: string | null
  handledAt: Date | null
  createdAt: Date
}

function missingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "42P01" || /relation .* does not exist/i.test(String((error as Error)?.message ?? ""))
}

function mapRow(row: Record<string, unknown>): ErrorReport {
  return {
    id: Number(row.id),
    postId: row.post_id === null || row.post_id === undefined ? null : Number(row.post_id),
    postSlug: String(row.post_slug ?? ""),
    quote: row.quote === null || row.quote === undefined ? null : String(row.quote),
    message: String(row.message ?? ""),
    contact: row.contact === null || row.contact === undefined ? null : String(row.contact),
    pageUrl: row.page_url === null || row.page_url === undefined ? null : String(row.page_url),
    status: String(row.status ?? "new") as ErrorReportStatus,
    handledBy: row.handled_by === null || row.handled_by === undefined ? null : String(row.handled_by),
    handledAt: row.handled_at === null || row.handled_at === undefined ? null : new Date(String(row.handled_at)),
    createdAt: new Date(String(row.created_at)),
  }
}

export type CreateReportResult = { ok: true; id: number } | { ok: false; reason: "missing_table" | "invalid" | "failed" }

export async function createErrorReport(input: {
  postId: number | null
  postSlug: string
  quote?: string | null
  message: string
  contact?: string | null
  pageUrl?: string | null
  ipHash: string | null
}): Promise<CreateReportResult> {
  const slug = String(input.postSlug ?? "").trim()
  const message = String(input.message ?? "").trim()
  if (!slug || message.length < 3) return { ok: false, reason: "invalid" }

  const quote = input.quote ? String(input.quote).trim().slice(0, REPORT_QUOTE_MAX) : null
  const contact = input.contact ? String(input.contact).trim().slice(0, 320) : null
  const pageUrl = input.pageUrl ? String(input.pageUrl).trim().slice(0, 1000) : null

  try {
    const rows = (await sql`
      INSERT INTO error_reports (post_id, post_slug, quote, message, contact, page_url, ip_hash)
      VALUES (${input.postId}::int,
              ${slug}::text,
              ${quote}::text,
              ${message.slice(0, REPORT_MESSAGE_MAX)}::text,
              ${contact}::text,
              ${pageUrl}::text,
              ${input.ipHash}::text)
      RETURNING id
    `) as { id: number }[]
    const row = rows[0]
    if (!row) return { ok: false, reason: "failed" }
    return { ok: true, id: Number(row.id) }
  } catch (error) {
    if (missingTable(error)) return { ok: false, reason: "missing_table" }
    logOnce("error-report-create", error)
    return { ok: false, reason: "failed" }
  }
}

export async function listErrorReports(
  status: ErrorReportStatus | "all" = "new",
  limit = 100,
): Promise<ErrorReport[]> {
  const capped = Math.min(Math.max(limit, 1), 200)
  try {
    const rows =
      status === "all"
        ? ((await sql`
            SELECT * FROM error_reports ORDER BY created_at DESC LIMIT ${capped}::int
          `) as Record<string, unknown>[])
        : ((await sql`
            SELECT * FROM error_reports
             WHERE status = ${status}::text
             ORDER BY created_at DESC
             LIMIT ${capped}::int
          `) as Record<string, unknown>[])
    return rows.map(mapRow)
  } catch (error) {
    if (missingTable(error)) return []
    logOnce("error-report-list", error)
    return []
  }
}

/** Counts per status, for the queue's filter chips. */
export async function errorReportCounts(): Promise<Record<ErrorReportStatus, number>> {
  const empty: Record<ErrorReportStatus, number> = { new: 0, accepted: 0, rejected: 0, duplicate: 0 }
  try {
    const rows = (await sql`
      SELECT status, count(*)::int AS total FROM error_reports GROUP BY status
    `) as { status: string; total: number }[]
    for (const row of rows) {
      const status = String(row.status) as ErrorReportStatus
      if (status in empty) empty[status] = Number(row.total)
    }
    return empty
  } catch (error) {
    if (missingTable(error)) return empty
    logOnce("error-report-counts", error)
    return empty
  }
}

export async function countNewErrorReports(): Promise<number> {
  try {
    const rows = (await sql`
      SELECT count(*)::int AS total FROM error_reports WHERE status = 'new'
    `) as { total: number }[]
    return Number(rows[0]?.total ?? 0)
  } catch (error) {
    if (missingTable(error)) return 0
    logOnce("error-report-count-new", error)
    return 0
  }
}

export type SetStatusResult = { ok: true } | { ok: false; reason: "missing_table" | "not_found" | "failed" }

export async function setErrorReportStatus(input: {
  id: number
  status: ErrorReportStatus
  handledBy: string
}): Promise<SetStatusResult> {
  const status = ERROR_REPORT_STATUSES.includes(input.status) ? input.status : null
  if (!status) return { ok: false, reason: "not_found" }

  try {
    const rows = (await sql`
      UPDATE error_reports
         SET status = ${status}::text,
             handled_by = ${input.handledBy}::text,
             handled_at = now()
       WHERE id = ${input.id}::int
      RETURNING id
    `) as { id: number }[]
    if (!rows[0]) return { ok: false, reason: "not_found" }
    return { ok: true }
  } catch (error) {
    if (missingTable(error)) return { ok: false, reason: "missing_table" }
    logOnce("error-report-status", error)
    return { ok: false, reason: "failed" }
  }
}
