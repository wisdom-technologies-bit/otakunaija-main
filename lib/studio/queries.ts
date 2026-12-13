/**
 * Read models for the contributor studio.
 *
 * Rules this file follows:
 *  - every query takes the contributor id and scopes to it (no IDOR, ever)
 *  - the overview is ONE query (a CTE bundle) so a phone on a weak connection
 *    does not wait for five round trips; the article list is one count + one page
 *  - nothing here returns money, and nothing here reads a draft from `posts`
 *  - the notifications table is additive SQL: when it is missing the reads
 *    degrade to empty instead of throwing (see lib/studio/features.ts)
 */
import { sql } from "@/lib/db"
import { studioFeatures } from "./features"
import {
  ARTICLES_PAGE_SIZE,
  OVERVIEW_CHART_DAYS,
  REVIEW_MEDIAN_SAMPLE,
  type ArticleSort,
  type AnalyticsRange,
} from "./constants"

// ---------------------------------------------------------------------------
// Shared shapes
// ---------------------------------------------------------------------------

export type SubmissionStatus =
  | "draft"
  | "submitted"
  | "changes_requested"
  | "approved"
  // Prompt 54 Part 4: the workflow's own states.
  | "scheduled"
  | "published"
  | "archived"
  | "publish_failed"
  | "rejected"
  | "withdrawn"
  | "unpublished"

export type OverviewData = {
  counts: Record<string, number>
  publishedPosts: number
  windows: {
    raw7: number
    qualified7: number
    rawPrev7: number
    qualifiedPrev7: number
    raw30: number
    qualified30: number
    rawPrev30: number
    qualifiedPrev30: number
  }
  series: { day: string; raw: number; qualified: number }[]
  top: { id: number; title: string; slug: string; qualified: number; raw: number }[]
  activity: {
    id: number
    action: string
    actorType: string
    actor: string | null
    createdAt: string
    submissionId: number
    title: string
    detail: Record<string, unknown>
  }[]
  reviewSeconds: number[]
  approvedCount: number
}

type OverviewJson = {
  status: Record<string, number> | null
  published: number | null
  windows: Record<string, number> | null
  series: { day: string; raw: number; qualified: number }[] | null
  top: { id: number; title: string; slug: string; qualified: number; raw: number }[] | null
  activity:
    | {
        id: number
        action: string
        actor_type: string
        actor: string | null
        created_at: string
        submission_id: number
        title: string
        detail: Record<string, unknown>
      }[]
    | null
  reviews: { seconds: number }[] | null
  approved: number | null
}

/**
 * One query for the whole overview.
 *
 * `mine` is the contributor's submissions; `ev` is their view events for the
 * last 60 days (enough for a 30-day window plus its comparison window).
 */
export async function getOverview(contributorId: number): Promise<OverviewData> {
  const rows = (await sql`
    WITH mine AS (
      SELECT id, status, submitted_at, reviewed_at, title
        FROM contributor_submissions
       WHERE contributor_id = ${contributorId}
    ),
    my_posts AS (
      SELECT id, title, slug FROM posts WHERE contributor_id = ${contributorId}
    ),
    ev AS (
      SELECT e.post_id, e.day, e.qualified
        FROM post_view_events e
       WHERE e.post_id IN (SELECT id FROM my_posts)
         AND e.day >= current_date - 59
    ),
    status_counts AS (
      SELECT status, count(*)::int AS c FROM mine GROUP BY status
    ),
    windows AS (
      SELECT
        count(*) FILTER (WHERE day >= current_date - 6)::int AS raw7,
        count(*) FILTER (WHERE day >= current_date - 6 AND qualified)::int AS qualified7,
        count(*) FILTER (WHERE day >= current_date - 13 AND day < current_date - 6)::int AS raw_prev7,
        count(*) FILTER (WHERE day >= current_date - 13 AND day < current_date - 6 AND qualified)::int AS qualified_prev7,
        count(*) FILTER (WHERE day >= current_date - 29)::int AS raw30,
        count(*) FILTER (WHERE day >= current_date - 29 AND qualified)::int AS qualified30,
        count(*) FILTER (WHERE day >= current_date - 59 AND day < current_date - 29)::int AS raw_prev30,
        count(*) FILTER (WHERE day >= current_date - 59 AND day < current_date - 29 AND qualified)::int AS qualified_prev30
      FROM ev
    ),
    day_series AS (
      SELECT d::date AS day,
             COALESCE(count(ev.post_id), 0)::int AS raw,
             COALESCE(count(ev.post_id) FILTER (WHERE ev.qualified), 0)::int AS qualified
        FROM generate_series((current_date - ${OVERVIEW_CHART_DAYS - 1}::int)::date, current_date, interval '1 day') AS d
        LEFT JOIN ev ON ev.day = d::date
       GROUP BY d
       ORDER BY d
    ),
    top_posts AS (
      SELECT p.id, p.title, p.slug,
             count(*) FILTER (WHERE ev.qualified)::int AS qualified,
             count(*)::int AS raw
        FROM ev
        JOIN my_posts p ON p.id = ev.post_id
       WHERE ev.day >= current_date - 29
       GROUP BY p.id, p.title, p.slug
       ORDER BY qualified DESC, raw DESC
       LIMIT 5
    ),
    activity AS (
      SELECT e.id, e.action, e.actor_type, e.actor, e.created_at, e.detail,
             e.submission_id, s.title
        FROM contributor_submission_events e
        JOIN mine s ON s.id = e.submission_id
       ORDER BY e.created_at DESC
       LIMIT 12
    ),
    reviews AS (
      SELECT EXTRACT(EPOCH FROM (reviewed_at - submitted_at))::int AS seconds
        FROM mine
       WHERE reviewed_at IS NOT NULL AND submitted_at IS NOT NULL
       ORDER BY reviewed_at DESC
       LIMIT ${REVIEW_MEDIAN_SAMPLE}
    )
    SELECT json_build_object(
      'status', (SELECT COALESCE(json_object_agg(status, c), '{}'::json) FROM status_counts),
      'published', (SELECT count(*)::int FROM my_posts),
      'windows', (SELECT row_to_json(w) FROM windows w),
      'series', (SELECT COALESCE(json_agg(s), '[]'::json) FROM day_series s),
      'top', (SELECT COALESCE(json_agg(t), '[]'::json) FROM top_posts t),
      'activity', (SELECT COALESCE(json_agg(a), '[]'::json) FROM activity a),
      'reviews', (SELECT COALESCE(json_agg(r), '[]'::json) FROM reviews r),
      'approved', (SELECT count(*)::int FROM mine WHERE status = 'approved')
    ) AS data
  `) as { data: OverviewJson }[]

  const data = rows[0]?.data
  const counts = (data?.status ?? {}) as Record<string, number>
  const w = data?.windows ?? {}

  return {
    counts,
    publishedPosts: Number(data?.published ?? 0),
    windows: {
      raw7: Number(w.raw7 ?? 0),
      qualified7: Number(w.qualified7 ?? 0),
      rawPrev7: Number(w.raw_prev7 ?? 0),
      qualifiedPrev7: Number(w.qualified_prev7 ?? 0),
      raw30: Number(w.raw30 ?? 0),
      qualified30: Number(w.qualified30 ?? 0),
      rawPrev30: Number(w.raw_prev30 ?? 0),
      qualifiedPrev30: Number(w.qualified_prev30 ?? 0),
    },
    series: (data?.series ?? []).map((row) => ({
      day: row.day,
      raw: Number(row.raw),
      qualified: Number(row.qualified),
    })),
    top: (data?.top ?? []).map((row) => ({
      id: Number(row.id),
      title: row.title,
      slug: row.slug,
      qualified: Number(row.qualified),
      raw: Number(row.raw),
    })),
    activity: (data?.activity ?? []).map((row) => ({
      id: Number(row.id),
      action: row.action,
      actorType: row.actor_type,
      actor: row.actor,
      createdAt: row.created_at,
      submissionId: Number(row.submission_id),
      title: row.title,
      detail: row.detail ?? {},
    })),
    reviewSeconds: (data?.reviews ?? []).map((row) => Number(row.seconds)).filter((n) => Number.isFinite(n)),
    approvedCount: Number(data?.approved ?? 0),
  }
}

/** Median of the last decisions, or null when there are fewer than 5. */
export function medianReviewSeconds(seconds: number[]): number | null {
  if (seconds.length < 5) return null
  const sorted = [...seconds].sort((a, b) => a - b)
  const mid = Math.floor(sorted.length / 2)
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
}

// ---------------------------------------------------------------------------
// Articles
// ---------------------------------------------------------------------------

export type ArticleRow = {
  id: number
  title: string
  status: SubmissionStatus
  wordCount: number
  updatedAt: string
  submittedAt: string | null
  reviewedAt: string | null
  editorNote: string | null
  postId: number | null
  postSlug: string | null
  category: string | null
  hasJson: boolean
  /** 4.8: when a scheduled piece goes live. Null for everything else. */
  scheduledFor: string | null
}

export type ArticleFilters = {
  tab: string
  query?: string
  sort?: ArticleSort
  page?: number
}

export async function listArticles(
  contributorId: number,
  filters: ArticleFilters,
  statuses: string[] | null,
): Promise<{ rows: ArticleRow[]; total: number; page: number; pageSize: number }> {
  const page = Math.max(1, filters.page ?? 1)
  const pageSize = ARTICLES_PAGE_SIZE
  const offset = (page - 1) * pageSize
  const search = (filters.query ?? "").trim()
  const like = search ? `%${search.replace(/[%_]/g, (m) => `\\${m}`)}%` : null
  const sort = filters.sort ?? "updated"

  const rows = (await sql`
    WITH mine AS (
      SELECT s.id, s.title, s.status, s.word_count, s.updated_at, s.submitted_at,
             s.reviewed_at, s.editor_note, s.post_id, s.category,
             s.scheduled_for,
             p.slug AS post_slug
        FROM contributor_submissions s
        LEFT JOIN posts p ON p.id = s.post_id
       WHERE s.contributor_id = ${contributorId}
         AND (${statuses === null} OR s.status = ANY(${statuses ?? []}::text[]))
         AND (${like === null} OR s.title ILIKE ${like ?? ""})
    )
    SELECT *, count(*) OVER ()::int AS total
      FROM mine
     ORDER BY
       CASE WHEN ${sort} = 'title' THEN title END ASC,
       CASE WHEN ${sort} = 'status' THEN status END ASC,
       CASE WHEN ${sort} = 'updated' THEN updated_at END DESC,
       updated_at DESC
     LIMIT ${pageSize} OFFSET ${offset}
  `) as unknown as Array<{
    id: number
    title: string
    status: SubmissionStatus
    word_count: number
    updated_at: string
    submitted_at: string | null
    reviewed_at: string | null
    editor_note: string | null
    post_id: number | null
    post_slug: string | null
    category: string | null
    scheduled_for: string | null
    total: number
  }>

  const total = rows[0]?.total ?? 0
  return {
    total,
    page,
    pageSize,
    rows: rows.map((row) => ({
      id: Number(row.id),
      title: row.title,
      status: row.status,
      wordCount: Number(row.word_count),
      updatedAt: row.updated_at,
      submittedAt: row.submitted_at,
      reviewedAt: row.reviewed_at,
      editorNote: row.editor_note,
      postId: row.post_id ? Number(row.post_id) : null,
      postSlug: row.post_slug,
      category: row.category,
      hasJson: false,
      scheduledFor: row.scheduled_for ?? null,
    })),
  }
}

// ---------------------------------------------------------------------------
// Analytics
// ---------------------------------------------------------------------------

export type AnalyticsRow = {
  postId: number
  title: string
  slug: string
  publishedAt: string
  raw: number
  qualified: number
  disqualified: number
}

export type AnalyticsData = {
  range: AnalyticsRange
  rows: AnalyticsRow[]
  totals: { raw: number; qualified: number }
  reasons: { reason: string; count: number }[]
}

export async function getAnalytics(contributorId: number, range: AnalyticsRange): Promise<AnalyticsData> {
  const rows = (await sql`
    WITH my_posts AS (
      SELECT id, title, slug, published_at FROM posts WHERE contributor_id = ${contributorId}
    ),
    per_post AS (
      SELECT p.id, p.title, p.slug, p.published_at,
             count(e.id)::int AS raw,
             count(e.id) FILTER (WHERE e.qualified)::int AS qualified
        FROM my_posts p
        LEFT JOIN post_view_events e
               ON e.post_id = p.id
              AND e.day >= (current_date - ${range - 1}::int)::date
       GROUP BY p.id, p.title, p.slug, p.published_at
    ),
    reasons AS (
      SELECT COALESCE(e.reason, 'unknown') AS reason, count(*)::int AS count
        FROM post_view_events e
        JOIN my_posts p ON p.id = e.post_id
       WHERE e.qualified = false
         AND e.day >= (current_date - ${range - 1}::int)::date
       GROUP BY 1
    )
    SELECT json_build_object(
      'posts', (SELECT COALESCE(json_agg(x), '[]'::json) FROM (
                  SELECT * FROM per_post ORDER BY qualified DESC, raw DESC
                ) x),
      'reasons', (SELECT COALESCE(json_agg(r), '[]'::json) FROM (
                    SELECT * FROM reasons ORDER BY count DESC
                  ) r)
    ) AS data
  `) as { data: { posts: AnalyticsRow[]; reasons: { reason: string; count: number }[] } }[]

  const data = rows[0]?.data
  const posts = data?.posts ?? []
  return {
    range,
    rows: posts.map((row) => ({
      postId: Number(row.postId ?? (row as unknown as { id: number }).id),
      title: row.title,
      slug: row.slug,
      publishedAt: row.publishedAt ?? (row as unknown as { published_at: string }).published_at,
      raw: Number(row.raw),
      qualified: Number(row.qualified),
      disqualified: Number(row.raw) - Number(row.qualified),
    })),
    totals: posts.reduce(
      (acc, row) => ({ raw: acc.raw + Number(row.raw), qualified: acc.qualified + Number(row.qualified) }),
      { raw: 0, qualified: 0 },
    ),
    reasons: (data?.reasons ?? []).map((row) => ({ reason: row.reason, count: Number(row.count) })),
  }
}

// ---------------------------------------------------------------------------
// Notifications
// ---------------------------------------------------------------------------

export type NotificationRow = {
  id: number
  kind: string
  title: string
  body: string | null
  href: string | null
  readAt: string | null
  createdAt: string
}

export async function listNotifications(
  contributorId: number,
  limit = 50,
): Promise<{ rows: NotificationRow[]; unread: number; available: boolean }> {
  const features = await studioFeatures()
  if (!features.notifications) return { rows: [], unread: 0, available: false }

  try {
    const rows = (await sql`
      SELECT id, kind, title, body, href, read_at, created_at,
             count(*) FILTER (WHERE read_at IS NULL) OVER ()::int AS unread
        FROM contributor_notifications
       WHERE contributor_id = ${contributorId}
       ORDER BY created_at DESC
       LIMIT ${limit}
    `) as unknown as Array<{
      id: number
      kind: string
      title: string
      body: string | null
      href: string | null
      read_at: string | null
      created_at: string
      unread: number
    }>
    return {
      available: true,
      unread: Number(rows[0]?.unread ?? 0),
      rows: rows.map((row) => ({
        id: Number(row.id),
        kind: row.kind,
        title: row.title,
        body: row.body,
        href: row.href,
        readAt: row.read_at,
        createdAt: row.created_at,
      })),
    }
  } catch {
    return { rows: [], unread: 0, available: false }
  }
}

export async function unreadNotificationCount(contributorId: number): Promise<number> {
  const features = await studioFeatures()
  if (!features.notifications) return 0
  try {
    const rows = (await sql`
      SELECT count(*)::int AS c FROM contributor_notifications
       WHERE contributor_id = ${contributorId} AND read_at IS NULL
    `) as { c: number }[]
    return Number(rows[0]?.c ?? 0)
  } catch {
    return 0
  }
}

/** "Needs your attention" strip: hidden when empty. */
export type AttentionItem = {
  id: string
  tone: "warn" | "danger" | "info"
  title: string
  body: string
  href: string
  action: string
}

export async function getAttentionItems(
  contributorId: number,
  contributor: { terms_version: string | null; bio: string | null; avatar_url: string | null; airtm_email: string | null },
  requiredTermsVersion: string,
): Promise<AttentionItem[]> {
  const rows = (await sql`
    SELECT id, title, status, editor_note
      FROM contributor_submissions
     WHERE contributor_id = ${contributorId}
       AND status IN ('changes_requested', 'rejected')
     ORDER BY updated_at DESC
     LIMIT 10
  `) as { id: number; title: string; status: string; editor_note: string | null }[]

  const items: AttentionItem[] = rows.map((row) => ({
    id: `submission-${row.id}`,
    tone: row.status === "rejected" ? "danger" : "warn",
    title:
      row.status === "rejected"
        ? `“${row.title || "Untitled"}” was not accepted`
        : `Changes requested on “${row.title || "Untitled"}”`,
    body: row.editor_note?.trim() || (row.status === "rejected" ? "No reason was recorded." : "Open the article to see what to fix."),
    href: `/contributor/articles/${row.id}/edit`,
    action: "Open",
  }))

  if (contributor.terms_version !== requiredTermsVersion) {
    items.unshift({
      id: "terms",
      tone: "warn",
      title: "The contributor terms changed",
      body: "Accept the current terms to keep submitting articles.",
      href: "/contributors/terms",
      action: "Read and accept",
    })
  }

  const missing: string[] = []
  if (!contributor.bio) missing.push("a short bio")
  if (!contributor.avatar_url) missing.push("a profile photo")
  if (missing.length > 0) {
    items.push({
      id: "profile",
      tone: "info",
      title: "Finish your profile",
      body: `Your author page is missing ${missing.join(" and ")}.`,
      href: "/contributor/profile",
      action: "Edit profile",
    })
  }

  return items
}

/** Counts per status for the article tabs. One grouped query. */
export async function getStatusCounts(contributorId: number): Promise<Record<string, number>> {
  const rows = (await sql`
    SELECT status, count(*)::int AS c
      FROM contributor_submissions
     WHERE contributor_id = ${contributorId}
     GROUP BY status
  `) as { status: string; c: number }[]
  const out: Record<string, number> = {}
  for (const row of rows) out[row.status] = Number(row.c)
  return out
}

/**
 * Tags already used on the site, for the editor's autosuggest.
 *
 * Best effort: a missing table or an empty site returns an empty list and the
 * writer simply types a tag. Never throws into a page render.
 */
export async function listTagSuggestions(limit = 40): Promise<string[]> {
  try {
    const rows = (await sql`
      SELECT tag
        FROM (SELECT DISTINCT unnest(tags) AS tag FROM posts WHERE tags IS NOT NULL) AS t
       WHERE tag IS NOT NULL AND tag <> ''
       ORDER BY tag
       LIMIT ${limit}
    `) as { tag: string }[]
    return rows.map((row) => row.tag)
  } catch {
    return []
  }
}

/** Contributor names and ids, for a filter dropdown. Safe fields only. */
export async function listContributorOptions(limit = 200): Promise<{ id: number; name: string }[]> {
  try {
    const rows = (await sql`
      SELECT id, display_name FROM contributors
       WHERE status IN ('active', 'paused')
       ORDER BY display_name ASC
       LIMIT ${Math.min(Math.max(limit, 1), 500)}
    `) as { id: number; display_name: string | null }[]
    return rows.map((row) => ({ id: Number(row.id), name: row.display_name ?? `Contributor ${row.id}` }))
  } catch {
    return []
  }
}
