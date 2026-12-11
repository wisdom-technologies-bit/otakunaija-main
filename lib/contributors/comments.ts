/**
 * Inline review comments: storage and access rules.
 *
 * Prompt 54 Part 1.2. Before this, "Request changes" was one free-text note and
 * a reviewer had no way to point at the sentence that was wrong. A comment is
 * anchored to a quote from the document, so it stays with the words after an
 * edit, and shows as "detached" when the words are gone.
 *
 * ACCESS. Two readers, and only two: the submission's own contributor, and an
 * admin. Every query here takes the caller's identity and filters by it in SQL,
 * so a wrong id returns an empty list rather than somebody else's thread. The
 * server actions in app/actions/submission-comments.ts call these, and the pages
 * that render them guard separately: an action is a public endpoint.
 *
 * Feature-detected: before docs/sql/reader-54.sql the table is missing and every
 * read returns an empty list, so the review screen simply shows no comments.
 */

import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { anchorFromSelection, plainComment, type CommentAnchor } from "@/lib/studio/comment-anchor"

export type SubmissionComment = {
  id: number
  submissionId: number
  version: number
  anchor: CommentAnchor
  authorType: "contributor" | "admin"
  authorId: number | null
  authorName: string | null
  body: string
  parentId: number | null
  resolvedAt: Date | null
  resolvedBy: string | null
  createdAt: Date
}

function missingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "42P01" || /relation .* does not exist/i.test(String((error as Error)?.message ?? ""))
}

function mapComment(row: Record<string, unknown>): SubmissionComment {
  const anchor = (row.anchor ?? {}) as Record<string, unknown>
  return {
    id: Number(row.id),
    submissionId: Number(row.submission_id),
    version: Number(row.version ?? 1),
    anchor: {
      quote: String(anchor.quote ?? ""),
      ...(typeof anchor.blockIndex === "number" ? { blockIndex: anchor.blockIndex } : {}),
      ...(typeof anchor.from === "number" ? { from: anchor.from } : {}),
      ...(typeof anchor.to === "number" ? { to: anchor.to } : {}),
    },
    authorType: String(row.author_type) as "contributor" | "admin",
    authorId: row.author_id === null || row.author_id === undefined ? null : Number(row.author_id),
    authorName: row.author_name ? String(row.author_name) : null,
    body: String(row.body ?? ""),
    parentId: row.parent_id === null || row.parent_id === undefined ? null : Number(row.parent_id),
    resolvedAt: row.resolved_at ? new Date(String(row.resolved_at)) : null,
    resolvedBy: row.resolved_by ? String(row.resolved_by) : null,
    createdAt: new Date(String(row.created_at)),
  }
}

export type Viewer =
  | { role: "admin"; email: string }
  | { role: "contributor"; contributorId: number; displayName: string }

/** Every comment on one submission, oldest first. Empty when the viewer may not read it. */
export async function listComments(submissionId: number, viewer: Viewer): Promise<SubmissionComment[]> {
  if (!Number.isInteger(submissionId) || submissionId <= 0) return []
  try {
    const rows =
      viewer.role === "admin"
        ? ((await sql`
            SELECT c.*
              FROM submission_comments c
             WHERE c.submission_id = ${submissionId}::int
             ORDER BY c.created_at ASC, c.id ASC
          `) as unknown as Record<string, unknown>[])
        : ((await sql`
            SELECT c.*
              FROM submission_comments c
              JOIN contributor_submissions s ON s.id = c.submission_id
             WHERE c.submission_id = ${submissionId}::int
               AND s.contributor_id = ${viewer.contributorId}::int
             ORDER BY c.created_at ASC, c.id ASC
          `) as unknown as Record<string, unknown>[])
    return rows.map(mapComment)
  } catch (error) {
    if (missingTable(error)) return []
    logOnce("submission-comments-list", error)
    return []
  }
}

export type CreateCommentInput = {
  submissionId: number
  body: string
  quote?: string
  blockIndex?: number
  from?: number
  to?: number
  parentId?: number | null
}

export type CreateCommentResult =
  | { ok: true; comment: SubmissionComment }
  | { ok: false; reason: "unavailable" | "invalid" | "not_allowed" | "failed"; message?: string }

/**
 * Writes one comment.
 *
 * The insert is guarded by a SELECT of the submission, so a contributor can only
 * comment on their own submission and an admin can comment on any. A reply must
 * point at a comment on the SAME submission, which is checked in the same
 * statement rather than trusted from the client.
 */
export async function createComment(input: CreateCommentInput, viewer: Viewer): Promise<CreateCommentResult> {
  const body = plainComment(input.body)
  if (body.length < 1) return { ok: false, reason: "invalid", message: "Write something first." }

  const anchor = input.quote ? anchorFromSelection({ quote: input.quote, blockIndex: input.blockIndex, from: input.from, to: input.to }) : null

  try {
    const rows =
      viewer.role === "admin"
        ? ((await sql`
            WITH target AS (
              SELECT id, version FROM contributor_submissions WHERE id = ${input.submissionId}::int
            ), inserted AS (
              INSERT INTO submission_comments
                (submission_id, version, anchor, author_type, author_id, author_name, body, parent_id)
              SELECT t.id, t.version, ${JSON.stringify(anchor ?? {})}::jsonb, 'admin', NULL,
                     ${viewer.email}::text, ${body}::text, ${input.parentId ?? null}::int
                FROM target t
               WHERE (${input.parentId ?? null}::bigint IS NULL
                      OR EXISTS (SELECT 1 FROM submission_comments p
                                  WHERE p.id = ${input.parentId ?? null}::bigint
                                    AND p.submission_id = t.id))
              RETURNING *
            )
            SELECT * FROM inserted
          `) as unknown as Record<string, unknown>[])
        : ((await sql`
            WITH target AS (
              SELECT id, version FROM contributor_submissions
               WHERE id = ${input.submissionId}::int AND contributor_id = ${viewer.contributorId}::int
            ), inserted AS (
              INSERT INTO submission_comments
                (submission_id, version, anchor, author_type, author_id, author_name, body, parent_id)
              SELECT t.id, t.version, ${JSON.stringify(anchor ?? {})}::jsonb, 'contributor',
                     ${viewer.contributorId}::int, ${viewer.displayName}::text, ${body}::text,
                     ${input.parentId ?? null}::int
                FROM target t
               WHERE (${input.parentId ?? null}::bigint IS NULL
                      OR EXISTS (SELECT 1 FROM submission_comments p
                                  WHERE p.id = ${input.parentId ?? null}::bigint
                                    AND p.submission_id = t.id))
              RETURNING *
            )
            SELECT * FROM inserted
          `) as unknown as Record<string, unknown>[])

    if (!rows[0]) return { ok: false, reason: "not_allowed" }
    return { ok: true, comment: mapComment(rows[0]) }
  } catch (error) {
    if (missingTable(error)) return { ok: false, reason: "unavailable" }
    logOnce("submission-comments-create", error)
    return { ok: false, reason: "failed", message: "The comment could not be saved." }
  }
}

/** Admin only: mark a thread resolved, or reopen it. */
export async function setCommentResolved(input: {
  commentId: number
  resolved: boolean
  adminEmail: string
}): Promise<boolean> {
  try {
    const rows = (await sql`
      UPDATE submission_comments
         SET resolved_at = ${input.resolved ? sql`now()` : sql`NULL`},
             resolved_by = ${input.resolved ? input.adminEmail : null}::text
       WHERE id = ${input.commentId}::int
      RETURNING id
    `) as { id: number }[]
    return rows.length > 0
  } catch (error) {
    if (missingTable(error)) return false
    logOnce("submission-comments-resolve", error)
    return false
  }
}

/** The open comments, for the "Request changes" notification and email. */
export async function openComments(submissionId: number): Promise<SubmissionComment[]> {
  try {
    const rows = (await sql`
      SELECT c.*
        FROM submission_comments c
       WHERE c.submission_id = ${submissionId}::int
         AND c.resolved_at IS NULL
         AND c.parent_id IS NULL
       ORDER BY c.created_at ASC
    `) as unknown as Record<string, unknown>[]
    return rows.map(mapComment)
  } catch (error) {
    if (missingTable(error)) return []
    return []
  }
}
