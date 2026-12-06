/**
 * Admin reads for the review queue and the contributor list.
 *
 * These are admin-only by construction: they are only imported by
 * /admin/submissions*, /admin/contributors* and the admin actions, all of which
 * call `requireAdminSession()`. They are never imported by a public route.
 */

import { sql } from "@/lib/db"
import type { ContributorRow, SubmissionRow } from "./repo"

export type QueueFilters = {
  status?: string
  category?: string
  contributor?: string
  trustLevel?: number
  flagged?: boolean
}

export type QueueRow = SubmissionRow & {
  contributor_display_name: string
  contributor_email: string
  contributor_slug: string
  contributor_trust_level: number
  contributor_status: string
  flagged: boolean
}

const REVIEWABLE = ["submitted", "changes_requested"] as const

export async function listReviewQueue(filters: QueueFilters = {}): Promise<QueueRow[]> {
  const status = filters.status && filters.status !== "all" ? filters.status : null
  const category = filters.category && filters.category !== "all" ? filters.category : null
  const contributor = filters.contributor?.trim() || null
  const trust = Number.isInteger(filters.trustLevel) ? filters.trustLevel : null

  const rows = (await sql`
    SELECT s.*,
           c.display_name AS contributor_display_name,
           c.email        AS contributor_email,
           c.slug         AS contributor_slug,
           c.trust_level  AS contributor_trust_level,
           c.status       AS contributor_status,
           (
             COALESCE(jsonb_array_length(COALESCE(s.similarity -> 'titleMatches', '[]'::jsonb)), 0) > 0
             OR COALESCE(jsonb_array_length(COALESCE(s.similarity -> 'bodyMatches', '[]'::jsonb)), 0) > 0
             OR COALESCE((s.similarity -> 'sourceCopy' ->> 'score')::numeric, 0) >= 0.45
             OR COALESCE(jsonb_array_length(COALESCE(s.similarity -> 'patterns', '[]'::jsonb)), 0) > 0
           ) AS flagged
      FROM contributor_submissions s
      JOIN contributors c ON c.id = s.contributor_id
     WHERE (${status}::text IS NULL OR s.status = ${status}::text)
       AND (${category}::text IS NULL OR s.category = ${category}::text)
       AND (${contributor}::text IS NULL
            OR c.display_name ILIKE ${contributor ? `%${contributor}%` : null}::text
            OR c.email ILIKE ${contributor ? `%${contributor}%` : null}::text)
       AND (${trust}::int IS NULL OR c.trust_level = ${trust}::int)
       AND (${filters.flagged ? true : false}::boolean = false OR (
             COALESCE(jsonb_array_length(COALESCE(s.similarity -> 'titleMatches', '[]'::jsonb)), 0) > 0
             OR COALESCE(jsonb_array_length(COALESCE(s.similarity -> 'bodyMatches', '[]'::jsonb)), 0) > 0
             OR COALESCE((s.similarity -> 'sourceCopy' ->> 'score')::numeric, 0) >= 0.45
             OR COALESCE(jsonb_array_length(COALESCE(s.similarity -> 'patterns', '[]'::jsonb)), 0) > 0
           ))
     ORDER BY COALESCE(s.submitted_at, s.updated_at) ASC
     LIMIT 200
  `) as unknown as QueueRow[]

  return rows
}

export type QueueCounts = Record<string, number> & { total: number }

export async function getQueueCounts(): Promise<QueueCounts> {
  const rows = (await sql`
    SELECT status, COUNT(*)::int AS count
      FROM contributor_submissions
     WHERE status IN ('submitted', 'changes_requested', 'draft', 'approved', 'rejected', 'withdrawn', 'unpublished')
     GROUP BY status
  `) as unknown as { status: string; count: number }[]
  const counts: QueueCounts = { total: 0 }
  for (const row of rows) {
    counts[row.status] = row.count
    counts.total += row.count
  }
  return counts
}

export type SubmissionDetail = {
  submission: SubmissionRow
  contributor: ContributorRow
  livePost: { id: number; slug: string; title: string; excerpt: string; content: string; category: string; tags: string[] | null } | null
}

export async function getSubmissionDetail(id: number): Promise<SubmissionDetail | null> {
  const rows = (await sql`
    SELECT s.*, row_to_json(c.*) AS contributor
      FROM contributor_submissions s
      JOIN contributors c ON c.id = s.contributor_id
     WHERE s.id = ${id}
     LIMIT 1
  `) as unknown as (SubmissionRow & { contributor: ContributorRow })[]

  const row = rows[0]
  if (!row) return null
  const { contributor, ...submission } = row

  let livePost: SubmissionDetail["livePost"] = null
  if (submission.post_id) {
    const posts = (await sql`
      SELECT id, slug, title, excerpt, content, category, tags
        FROM posts WHERE id = ${submission.post_id} LIMIT 1
    `) as unknown as NonNullable<SubmissionDetail["livePost"]>[]
    livePost = posts[0] ?? null
  }

  return { submission: submission as SubmissionRow, contributor, livePost }
}

export type AdminContributorRow = ContributorRow & {
  postCount: number
  waitingCount: number
  totalSubmissions: number
}

export async function listContributorsForAdmin(search?: string): Promise<AdminContributorRow[]> {
  const term = search?.trim() || null
  const rows = (await sql`
    SELECT c.*,
           (SELECT COUNT(*)::int FROM posts p WHERE p.contributor_id = c.id) AS post_count,
           (SELECT COUNT(*)::int FROM contributor_submissions s
             WHERE s.contributor_id = c.id AND s.status = 'submitted') AS waiting_count,
           (SELECT COUNT(*)::int FROM contributor_submissions s WHERE s.contributor_id = c.id) AS total_submissions
      FROM contributors c
     WHERE (${term}::text IS NULL
            OR c.display_name ILIKE ${term ? `%${term}%` : null}::text
            OR c.email ILIKE ${term ? `%${term}%` : null}::text
            OR c.slug ILIKE ${term ? `%${term}%` : null}::text)
     ORDER BY c.created_at DESC
     LIMIT 300
  `) as unknown as (ContributorRow & { post_count: number; waiting_count: number; total_submissions: number })[]

  return rows.map((row) => ({
    ...row,
    postCount: row.post_count,
    waitingCount: row.waiting_count,
    totalSubmissions: row.total_submissions,
  }))
}

export async function getContributorDetailForAdmin(id: number): Promise<ContributorRow | null> {
  const rows = (await sql`SELECT * FROM contributors WHERE id = ${id} LIMIT 1`) as unknown as ContributorRow[]
  return rows[0] ?? null
}

/** Reviewable statuses, exported so pages and actions agree. */
export const REVIEWABLE_STATUSES = REVIEWABLE
