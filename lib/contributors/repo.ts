/**
 * All SQL for contributor accounts and submissions.
 *
 * Every read and write here takes an explicit contributor id or an explicit
 * submission id that the caller has already authorised. There is no
 * "get submission by id" that skips the contributor scope: the scoped variants
 * are the only ones exposed (see `getSubmissionForContributor`), which is what
 * keeps IDOR out of the contributor routes.
 *
 * `posts` is a raw SQL table; nothing here ever selects a draft from it.
 */

import { sql } from "@/lib/db"
import type { ContributorSession } from "./auth"
import { CONTRIBUTOR_TERMS_VERSION, type TrustLevel } from "./constants"
import { countWords } from "./words"
import { studioFeatures } from "@/lib/studio/features"

export { countWords }

export type ContributorRow = {
  id: number
  email: string
  display_name: string
  slug: string
  bio: string | null
  avatar_url: string | null
  links: { url: string; label: string }[] | null
  country: string | null
  status: "active" | "suspended" | "banned"
  trust_level: number
  session_version: number
  terms_version: string | null
  terms_accepted_at: string | null
  airtm_email: string | null
  created_at: string
  last_login_at: string | null
  notes: string | null
  /** First-run tour completion (reader-54). Null until the writer finishes or skips it. */
  onboarded_at?: string | null
}

export type SubmissionStatus =
  | "draft"
  | "submitted"
  | "changes_requested"
  | "approved"
  // Prompt 54 Part 4: the workflow's own states. The column's CHECK constraint
  // was widened in docs/sql/reader-54.sql section 6.
  | "scheduled"
  | "published"
  | "archived"
  | "publish_failed"
  | "rejected"
  | "withdrawn"
  | "unpublished"


/**
 * Read time override, feature-detected.
 *
 * `contributor_submissions.read_time_override` arrives with studio-52's SQL. On
 * a deploy that runs before the owner applies it, the write is skipped and the
 * article simply keeps the calculated read time: no error, no lost draft.
 *
 * Scoped by contributor_id and status, so a stale tab cannot write to someone
 * else's row or to a submission that is already under review.
 */
async function writeReadTimeOverride(
  id: number,
  contributorId: number,
  override: number | null | undefined,
): Promise<boolean> {
  if (override === undefined) return false
  const features = await studioFeatures()
  if (!features.submissionExtras) return false
  const value = typeof override === "number" && Number.isInteger(override) ? override : null
  try {
    await sql`
      UPDATE contributor_submissions
         SET read_time_override = ${value}
       WHERE id = ${id}
         AND contributor_id = ${contributorId}
         AND status IN ('draft', 'changes_requested')
    `
    return true
  } catch {
    /* the column may have been dropped between the probe and the write */
    return false
  }
}

export type SubmissionRow = {
  id: number
  contributor_id: number
  post_id: number | null
  title: string
  slug: string | null
  excerpt: string | null
  content_md: string
  /** Canonical studio JSON, null on submissions written before the studio. */
  content_json?: unknown
  cover_image: string | null
  cover_credit: string | null
  /** Prompt 54 Part 2: the cover's alt text, stored instead of discarded. */
  cover_alt?: string | null
  /** Prompt 54 Part 1.5: optional search title and description. */
  seo_title?: string | null
  seo_description?: string | null
  category: string | null
  tags: string[] | null
  /** Manual read time in minutes; null means "calculate from the words". */
  read_time_override?: number | null
  /**
   * Prompt 54 Part 4.3: when a scheduled piece goes live. Null for everything
   * that is not scheduled. Optional because a deploy can land before
   * docs/sql/reader-54.sql adds the column.
   */
  scheduled_for?: string | null
  sources: { url: string; label: string }[] | null
  status: SubmissionStatus
  editor_note: string | null
  version: number
  word_count: number
  similarity: SubmissionSimilarity | null
  created_at: string
  updated_at: string
  submitted_at: string | null
  reviewed_at: string | null
  reviewed_by: string | null
}

export type SubmissionSimilarity = {
  titleMatches?: { kind: "post" | "submission"; id: number; title: string; score: number }[]
  bodyMatches?: { kind: "post" | "submission"; id: number; title: string; score: number }[]
  sourceCopy?: { url: string; score: number; checked: boolean; note?: string } | null
  patterns?: { code: string; detail: string }[]
  computedAt?: string
}

export type SubmissionEventRow = {
  id: number
  submission_id: number
  actor_type: "contributor" | "admin" | "system"
  actor: string | null
  action: string
  detail: Record<string, unknown>
  created_at: string
}

// ---------------------------------------------------------------------------
// Contributors
// ---------------------------------------------------------------------------

export async function getContributorByEmail(email: string): Promise<ContributorRow | null> {
  const rows = (await sql`
    SELECT * FROM contributors WHERE email = ${email.trim().toLowerCase()} LIMIT 1
  `) as unknown as ContributorRow[]
  return rows[0] ?? null
}

export async function getContributorById(id: number): Promise<ContributorRow | null> {
  const rows = (await sql`SELECT * FROM contributors WHERE id = ${id} LIMIT 1`) as unknown as ContributorRow[]
  return rows[0] ?? null
}

export async function getContributorBySlug(slug: string): Promise<ContributorRow | null> {
  const rows = (await sql`SELECT * FROM contributors WHERE slug = ${slug} LIMIT 1`) as unknown as ContributorRow[]
  return rows[0] ?? null
}

/**
 * Finds a free contributor slug. Reserved route words are skipped by the
 * caller's validation, but the loop still avoids collisions.
 */
export async function uniqueContributorSlug(base: string, excludeId?: number): Promise<string> {
  const root = base || "contributor"
  for (let n = 1; n <= 200; n += 1) {
    const candidate = n === 1 ? root : `${root}-${n}`
    const rows = (excludeId
      ? await sql`SELECT id FROM contributors WHERE slug = ${candidate} AND id <> ${excludeId} LIMIT 1`
      : await sql`SELECT id FROM contributors WHERE slug = ${candidate} LIMIT 1`) as unknown as { id: number }[]
    if (rows.length === 0) return candidate
  }
  return `${root}-${Date.now().toString(36)}`
}

export async function createContributor(input: {
  email: string
  displayName: string
  slug: string
  termsVersion?: string
}): Promise<ContributorRow> {
  const rows = (await sql`
    INSERT INTO contributors (email, display_name, slug, terms_version, terms_accepted_at)
    VALUES (
      ${input.email.trim().toLowerCase()},
      ${input.displayName},
      ${input.slug},
      ${input.termsVersion ?? null},
      ${input.termsVersion ? new Date().toISOString() : null}
    )
    RETURNING *
  `) as unknown as ContributorRow[]
  return rows[0]
}

/** Called only after a magic link is consumed successfully. */
export async function recordContributorLogin(id: number, termsVersion?: string): Promise<void> {
  if (termsVersion) {
    await sql`
      UPDATE contributors
         SET last_login_at = now(),
             terms_version = ${termsVersion},
             terms_accepted_at = now()
       WHERE id = ${id}
    `
    return
  }
  await sql`UPDATE contributors SET last_login_at = now() WHERE id = ${id}`
}

export async function bumpContributorSessionVersion(id: number): Promise<void> {
  await sql`UPDATE contributors SET session_version = session_version + 1 WHERE id = ${id}`
}

export async function setContributorStatus(
  id: number,
  status: ContributorRow["status"],
): Promise<void> {
  // Bumping the version at the same time makes every live cookie stop working
  // on its next request, not just future sign-ins.
  await sql`
    UPDATE contributors
       SET status = ${status},
           session_version = session_version + 1
     WHERE id = ${id}
  `
}

export async function setContributorTrustLevel(id: number, level: TrustLevel): Promise<void> {
  await sql`UPDATE contributors SET trust_level = ${level} WHERE id = ${id}`
}

export async function setContributorNotes(id: number, notes: string): Promise<void> {
  await sql`UPDATE contributors SET notes = ${notes} WHERE id = ${id}`
}

export async function updateContributorProfile(
  id: number,
  input: {
    displayName: string
    slug: string
    bio: string
    country: string
    airtmEmail: string
    links: { url: string; label: string }[]
    avatarUrl?: string | null
  },
): Promise<void> {
  await sql`
    UPDATE contributors
       SET display_name = ${input.displayName},
           slug = ${input.slug},
           bio = ${input.bio || null},
           country = ${input.country || null},
           airtm_email = ${input.airtmEmail || null},
           links = ${JSON.stringify(input.links)}::jsonb,
           avatar_url = ${input.avatarUrl ?? null}
     WHERE id = ${id}
  `
}

/** True once the contributor has at least one live post: the slug is then fixed. */
export async function hasPublishedPost(contributorId: number): Promise<boolean> {
  const rows = (await sql`
    SELECT 1 FROM posts WHERE contributor_id = ${contributorId} LIMIT 1
  `) as unknown as { "?column?": number }[]
  return rows.length > 0
}

/**
 * Deletes the account and its personal data. Published posts survive, with the
 * byline replaced by "OtakuNaija Contributor" (stated in the terms). Drafts and
 * submissions go with the account (ON DELETE CASCADE).
 */
export async function deleteContributorAccount(id: number): Promise<void> {
  await sql`UPDATE posts SET author = 'OtakuNaija Contributor', contributor_id = NULL, submission_id = NULL WHERE contributor_id = ${id}`
  await sql`DELETE FROM contributors WHERE id = ${id}`
}

export type ContributorExport = {
  exportedAt: string
  account: Omit<ContributorRow, "notes"> & { notes?: never }
  submissions: Array<Omit<SubmissionRow, "contributor_id">>
  publishedPosts: { id: number; slug: string; title: string; published_at: string }[]
}

export async function exportContributorData(id: number): Promise<ContributorExport | null> {
  const contributor = await getContributorById(id)
  if (!contributor) return null
  const submissions = (await sql`
    SELECT * FROM contributor_submissions WHERE contributor_id = ${id} ORDER BY created_at DESC
  `) as unknown as SubmissionRow[]
  const posts = (await sql`
    SELECT id, slug, title, published_at FROM posts WHERE contributor_id = ${id} ORDER BY published_at DESC
  `) as unknown as { id: number; slug: string; title: string; published_at: string }[]
  const { notes: _notes, ...account } = contributor
  return {
    exportedAt: new Date().toISOString(),
    account,
    submissions: submissions.map(({ contributor_id: _cid, ...rest }) => rest),
    publishedPosts: posts,
  }
}

// ---------------------------------------------------------------------------
// Magic-link tokens
// ---------------------------------------------------------------------------

export async function createLoginToken(input: {
  contributorId: number
  email: string
  tokenHash: string
  expiresAt: Date
  ipHash: string | null
}): Promise<void> {
  await sql`
    INSERT INTO contributor_login_tokens (token_hash, contributor_id, email, expires_at, ip_hash)
    VALUES (
      ${input.tokenHash},
      ${input.contributorId},
      ${input.email.trim().toLowerCase()},
      ${input.expiresAt.toISOString()},
      ${input.ipHash}
    )
  `
}

export type ConsumedToken = { contributorId: number; email: string; tokenHash: string }

/** Reads a token row without consuming it, so the caller can compare in constant time. */
export async function findLoginToken(tokenHash: string): Promise<
  { contributorId: number; email: string; tokenHash: string; usedAt: string | null; expiresAt: string } | null
> {
  const rows = (await sql`
    SELECT contributor_id, email, token_hash, used_at, expires_at
      FROM contributor_login_tokens
     WHERE token_hash = ${tokenHash}
     LIMIT 1
  `) as unknown as {
    contributor_id: number
    email: string
    token_hash: string
    used_at: string | null
    expires_at: string
  }[]
  const row = rows[0]
  if (!row) return null
  return {
    contributorId: row.contributor_id,
    email: row.email,
    tokenHash: row.token_hash,
    usedAt: row.used_at,
    expiresAt: row.expires_at,
  }
}

/**
 * Marks a token used. Returns the contributor id only if this call is the one
 * that consumed it: the `used_at IS NULL` guard makes replay impossible even
 * with two requests arriving at once.
 */
export async function consumeLoginToken(tokenHash: string): Promise<number | null> {
  const rows = (await sql`
    UPDATE contributor_login_tokens
       SET used_at = now()
     WHERE token_hash = ${tokenHash}
       AND used_at IS NULL
       AND expires_at > now()
     RETURNING contributor_id
  `) as unknown as { contributor_id: number }[]
  return rows[0]?.contributor_id ?? null
}

export async function deleteExpiredLoginTokens(): Promise<void> {
  await sql`DELETE FROM contributor_login_tokens WHERE expires_at < now() - interval '7 days'`
}

/** IP hashes this contributor signed in from in the last N days (own-view exclusion). */
export async function recentContributorIpHashes(contributorId: number, days: number): Promise<string[]> {
  const rows = (await sql`
    SELECT DISTINCT ip_hash
      FROM contributor_login_tokens
     WHERE contributor_id = ${contributorId}
       AND ip_hash IS NOT NULL
       AND created_at >= now() - ${`${days} days`}::interval
  `) as unknown as { ip_hash: string }[]
  return rows.map((row) => row.ip_hash)
}

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

export async function getSubmissionForContributor(
  id: number,
  contributorId: number,
): Promise<SubmissionRow | null> {
  const rows = (await sql`
    SELECT * FROM contributor_submissions WHERE id = ${id} AND contributor_id = ${contributorId} LIMIT 1
  `) as unknown as SubmissionRow[]
  return rows[0] ?? null
}

/**
 * Admin-only: reads a submission by id with NO contributor scoping.
 * Contributor-facing code must use `getSubmissionForContributor`.
 */
export async function getSubmissionForAdmin(id: number): Promise<SubmissionRow | null> {
  const rows = (await sql`SELECT * FROM contributor_submissions WHERE id = ${id} LIMIT 1`) as unknown as SubmissionRow[]
  return rows[0] ?? null
}

export async function listSubmissionsForContributor(contributorId: number): Promise<SubmissionRow[]> {
  const rows = (await sql`
    SELECT * FROM contributor_submissions
     WHERE contributor_id = ${contributorId}
     ORDER BY updated_at DESC
  `) as unknown as SubmissionRow[]
  return rows
}

export type SubmissionCounts = { waiting: number; day: number; week: number }

export async function getSubmissionCounts(contributorId: number): Promise<SubmissionCounts> {
  const rows = (await sql`
    SELECT
      COUNT(*) FILTER (WHERE status = 'submitted')::int AS waiting,
      COUNT(*) FILTER (WHERE submitted_at >= now() - interval '1 day')::int AS day,
      COUNT(*) FILTER (WHERE submitted_at >= now() - interval '7 days')::int AS week
    FROM contributor_submissions
    WHERE contributor_id = ${contributorId}
      AND status <> 'draft'
  `) as unknown as SubmissionCounts[]
  return rows[0] ?? { waiting: 0, day: 0, week: 0 }
}

export async function createSubmission(contributorId: number): Promise<SubmissionRow> {
  const rows = (await sql`
    INSERT INTO contributor_submissions (contributor_id, status)
    VALUES (${contributorId}, 'draft')
    RETURNING *
  `) as unknown as SubmissionRow[]
  return rows[0]
}

/** Draft autosave. Only a draft or a changes-requested submission is writable. */
export type DraftSaveInput = {
  title: string
  excerpt: string
  category: string
  tags: string[]
  coverImage: string
  coverCredit: string
  /** The cover's alt text, required by the checks and now actually stored. */
  coverAlt?: string
  contentMd: string
  sources: { url: string; label: string }[]
  wordCount: number
  /** Manual read time in minutes, or null for "calculate it". */
  readTimeOverride?: number | null
  /** Canonical studio JSON. Null/undefined keeps a markdown-only draft. */
  contentJson?: unknown
}

/**
 * The result of a draft write, with the conflict case named.
 *
 * A second tab (or a phone left open on the train) writes with the version it
 * read; if the row has moved on, the write is refused and the caller is handed
 * the current copy so it can ask the writer what to do. Silent overwrite of
 * someone else's words is the failure this exists to prevent.
 */
export type DraftSaveOutcome =
  | { status: "saved"; row: SubmissionRow }
  | { status: "conflict"; row: SubmissionRow }
  | { status: "not-found" }

export async function saveSubmissionDraftGuarded(
  id: number,
  contributorId: number,
  input: DraftSaveInput,
  baseVersion?: number | null,
): Promise<DraftSaveOutcome> {
  // The version guard lives in the UPDATE itself, so two concurrent writers
  // cannot both pass a read-then-write check.
  const guarded = typeof baseVersion === "number" && Number.isFinite(baseVersion)
  const rows = (guarded
    ? await sql`
        UPDATE contributor_submissions
           SET title = ${input.title},
               excerpt = ${input.excerpt},
               category = ${input.category || null},
               tags = ${input.tags},
               cover_image = ${input.coverImage || null},
               cover_credit = ${input.coverCredit || null},
               cover_alt = ${input.coverAlt || null},
               content_md = ${input.contentMd},
               content_json = ${input.contentJson === undefined || input.contentJson === null ? null : JSON.stringify(input.contentJson)}::jsonb,
               sources = ${JSON.stringify(input.sources)}::jsonb,
               word_count = ${input.wordCount},
               version = version + 1
         WHERE id = ${id}
           AND contributor_id = ${contributorId}
           AND status IN ('draft', 'changes_requested')
           AND version = ${baseVersion as number}
         RETURNING *
      `
    : await sql`
        UPDATE contributor_submissions
           SET title = ${input.title},
               excerpt = ${input.excerpt},
               category = ${input.category || null},
               tags = ${input.tags},
               cover_image = ${input.coverImage || null},
               cover_credit = ${input.coverCredit || null},
               cover_alt = ${input.coverAlt || null},
               content_md = ${input.contentMd},
               content_json = ${input.contentJson === undefined || input.contentJson === null ? null : JSON.stringify(input.contentJson)}::jsonb,
               sources = ${JSON.stringify(input.sources)}::jsonb,
               word_count = ${input.wordCount},
               version = version + 1
         WHERE id = ${id}
           AND contributor_id = ${contributorId}
           AND status IN ('draft', 'changes_requested')
         RETURNING *
      `) as unknown as SubmissionRow[]

  const row = rows[0]
  if (row) {
    // The override is a separate statement (the column is feature-detected), so
    // the returned row is patched rather than re-read. A refused write never
    // touches it: a stale tab must not change the read time of a newer copy.
    const wrote = await writeReadTimeOverride(id, contributorId, input.readTimeOverride)
    if (wrote) {
      row.read_time_override =
        typeof input.readTimeOverride === "number" && Number.isInteger(input.readTimeOverride)
          ? input.readTimeOverride
          : null
    }
    return { status: "saved", row }
  }

  // Nothing written: either it is gone / not editable, or the version moved.
  const current = await getSubmissionForContributor(id, contributorId)
  if (!current || (current.status !== "draft" && current.status !== "changes_requested")) {
    return { status: "not-found" }
  }
  return { status: "conflict", row: current }
}

export async function saveSubmissionDraft(
  id: number,
  contributorId: number,
  input: DraftSaveInput,
  baseVersion?: number | null,
): Promise<SubmissionRow | null> {
  const outcome = await saveSubmissionDraftGuarded(id, contributorId, input, baseVersion)
  return outcome.status === "saved" ? outcome.row : null
}

/**
 * Moves a draft to `submitted` and writes the audit row in one statement, so a
 * submission can never exist without its event.
 */
export async function submitSubmission(
  id: number,
  contributorId: number,
  input: {
    title: string
    slug: string
    excerpt: string
    category: string
    tags: string[]
    coverImage: string
    coverCredit: string
    coverAlt?: string
    contentMd: string
    sources: { url: string; label: string }[]
    wordCount: number
    similarity: SubmissionSimilarity
    readTimeOverride?: number | null
    contentJson?: unknown
  },
): Promise<SubmissionRow | null> {
  await writeReadTimeOverride(id, contributorId, input.readTimeOverride)
  const rows = (await sql`
    WITH updated AS (
      UPDATE contributor_submissions
         SET title = ${input.title},
             slug = ${input.slug},
             excerpt = ${input.excerpt},
             category = ${input.category},
             tags = ${input.tags},
             cover_image = ${input.coverImage},
             cover_credit = ${input.coverCredit},
             cover_alt = ${input.coverAlt || null},
             content_md = ${input.contentMd},
             content_json = ${input.contentJson === undefined || input.contentJson === null ? null : JSON.stringify(input.contentJson)}::jsonb,
             sources = ${JSON.stringify(input.sources)}::jsonb,
             word_count = ${input.wordCount},
             similarity = ${JSON.stringify(input.similarity)}::jsonb,
             status = 'submitted',
             submitted_at = now(),
             reviewed_at = NULL,
             reviewed_by = NULL,
             editor_note = NULL,
             version = version + 1
       WHERE id = ${id}
         AND contributor_id = ${contributorId}
         AND status IN ('draft', 'changes_requested')
       RETURNING *
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT id, 'contributor', ${String(contributorId)}::text, 'submitted',
             jsonb_build_object('word_count', ${input.wordCount}::int, 'version', version)
        FROM updated
    )
    SELECT * FROM updated
  `) as unknown as SubmissionRow[]
  return rows[0] ?? null
}

export async function withdrawSubmission(id: number, contributorId: number): Promise<boolean> {
  const rows = (await sql`
    WITH updated AS (
      UPDATE contributor_submissions
         SET status = 'withdrawn'
       WHERE id = ${id}
         AND contributor_id = ${contributorId}
         AND status IN ('submitted', 'changes_requested')
       RETURNING id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT id, 'contributor', ${String(contributorId)}::text, 'withdrawn', '{}'::jsonb FROM updated
    )
    SELECT id FROM updated
  `) as unknown as { id: number }[]
  return rows.length > 0
}

/** Contributor edit of a live post: a new submission row with post_id set. */
export async function createEditSubmission(
  contributorId: number,
  post: { id: number; title: string; excerpt: string; content: string; category: string; tags: string[] | null; cover_image: string | null },
): Promise<SubmissionRow> {
  const rows = (await sql`
    INSERT INTO contributor_submissions
      (contributor_id, post_id, title, excerpt, content_md, category, tags, cover_image, status, word_count)
    VALUES (
      ${contributorId},
      ${post.id},
      ${post.title},
      ${post.excerpt},
      ${post.content},
      ${post.category},
      ${post.tags ?? []},
      ${post.cover_image},
      'draft',
      ${countWords(post.content)}
    )
    RETURNING *
  `) as unknown as SubmissionRow[]
  return rows[0]
}

export async function listSubmissionEvents(submissionId: number): Promise<SubmissionEventRow[]> {
  const rows = (await sql`
    SELECT * FROM contributor_submission_events
     WHERE submission_id = ${submissionId}
     ORDER BY created_at ASC, id ASC
  `) as unknown as SubmissionEventRow[]
  return rows
}

/** Loads the contributor behind a verified session and enforces status + version. */
export async function contributorForSession(session: ContributorSession): Promise<ContributorRow | null> {
  const contributor = await getContributorById(session.cid)
  if (!contributor) return null
  if (contributor.status !== "active") return null
  if (contributor.session_version !== session.sv) return null
  return contributor
}

/** The terms version currently in force, re-exported so callers need one import. */
export const CURRENT_TERMS_VERSION = CONTRIBUTOR_TERMS_VERSION

// ---------------------------------------------------------------------------
// Cross-checks used by the originality report
// ---------------------------------------------------------------------------

export type SimilarityCandidateRow = {
  kind: "post" | "submission"
  id: number
  title: string
  body: string
}

/**
 * The candidate set for the duplicate check: the most recent posts and the most
 * recent submitted/approved submissions, capped so a submit stays fast.
 */
export async function loadSimilarityCandidates(excludeSubmissionId: number): Promise<SimilarityCandidateRow[]> {
  const posts = (await sql`
    SELECT id, title, content AS body
      FROM posts
     ORDER BY published_at DESC
     LIMIT 400
  `) as unknown as { id: number; title: string; body: string }[]
  const submissions = (await sql`
    SELECT id, title, content_md AS body
      FROM contributor_submissions
     WHERE id <> ${excludeSubmissionId}
       AND status IN ('submitted', 'approved', 'changes_requested')
     ORDER BY COALESCE(submitted_at, updated_at) DESC
     LIMIT 400
  `) as unknown as { id: number; title: string; body: string }[]

  return [
    ...posts.map((row) => ({ kind: "post" as const, id: row.id, title: row.title, body: row.body ?? "" })),
    ...submissions.map((row) => ({ kind: "submission" as const, id: row.id, title: row.title, body: row.body ?? "" })),
  ]
}

/** A live post that belongs to this contributor (for the "edit my post" flow). */
export async function getContributorPost(
  postId: number,
  contributorId: number,
): Promise<{
  id: number
  slug: string
  title: string
  excerpt: string
  content: string
  category: string
  tags: string[] | null
  cover_image: string | null
  published_at: string
} | null> {
  const rows = (await sql`
    SELECT id, slug, title, excerpt, content, category, tags, cover_image, published_at
      FROM posts
     WHERE id = ${postId} AND contributor_id = ${contributorId}
     LIMIT 1
  `) as unknown as {
    id: number
    slug: string
    title: string
    excerpt: string
    content: string
    category: string
    tags: string[] | null
    cover_image: string | null
    published_at: string
  }[]
  return rows[0] ?? null
}

/** Live posts by a contributor, newest first (dashboard + author page). */
export async function listContributorPosts(
  contributorId: number,
  options: { limit?: number; offset?: number } = {},
): Promise<
  { id: number; slug: string; title: string; excerpt: string; category: string; cover_image: string | null; published_at: string; read_time: number; views: number }[]
> {
  const limit = options.limit ?? 20
  const offset = options.offset ?? 0
  const rows = (await sql`
    SELECT id, slug, title, excerpt, category, cover_image, published_at, read_time, views
      FROM posts
     WHERE contributor_id = ${contributorId}
     ORDER BY published_at DESC
     LIMIT ${limit} OFFSET ${offset}
  `) as unknown as {
    id: number
    slug: string
    title: string
    excerpt: string
    category: string
    cover_image: string | null
    published_at: string
    read_time: number
    views: number
  }[]
  return rows
}

export async function countContributorPosts(contributorId: number): Promise<number> {
  const rows = (await sql`
    SELECT COUNT(*)::int AS count FROM posts WHERE contributor_id = ${contributorId}
  `) as unknown as { count: number }[]
  return rows[0]?.count ?? 0
}

/** A pending edit proposal for a live post, if one exists. */
export async function findPendingEdit(contributorId: number, postId: number): Promise<SubmissionRow | null> {
  const rows = (await sql`
    SELECT * FROM contributor_submissions
     WHERE contributor_id = ${contributorId}
       AND post_id = ${postId}
       AND status IN ('draft', 'submitted', 'changes_requested')
     ORDER BY updated_at DESC
     LIMIT 1
  `) as unknown as SubmissionRow[]
  return rows[0] ?? null
}

/**
 * Deletes a draft. Only a draft or a withdrawn row can be deleted, and only by
 * its owner: a submitted or published article has to go through the review
 * flow, never a quiet delete.
 */
export async function deleteDraft(id: number, contributorId: number): Promise<boolean> {
  const rows = (await sql`
    DELETE FROM contributor_submissions
     WHERE id = ${id}
       AND contributor_id = ${contributorId}
       AND status IN ('draft', 'withdrawn')
    RETURNING id
  `) as { id: number }[]
  return rows.length > 0
}

/**
 * Duplicates a submission as a fresh draft. The copy keeps the content and the
 * metadata but starts at version 1 with no post link, so it can never touch the
 * published article.
 */
export async function duplicateSubmission(id: number, contributorId: number): Promise<SubmissionRow | null> {
  const rows = (await sql`
    INSERT INTO contributor_submissions
      (contributor_id, title, excerpt, content_md, cover_image, cover_credit,
       category, tags, sources, status, word_count)
    SELECT contributor_id,
           left(title, 180) || ' (copy)',
           excerpt,
           content_md,
           cover_image,
           cover_credit,
           category,
           tags,
           sources,
           'draft',
           word_count
      FROM contributor_submissions
     WHERE id = ${id}
       AND contributor_id = ${contributorId}
       AND status IN ('draft', 'submitted', 'changes_requested', 'approved', 'rejected', 'withdrawn')
    RETURNING *
  `) as unknown as SubmissionRow[]
  return rows[0] ?? null
}
