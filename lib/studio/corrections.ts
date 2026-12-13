/**
 * The correction and update log.
 *
 * Prompt 54 Part 3.1. An append-only record of what changed after publication
 * and when readers were told. Four kinds, because they mean different things:
 * an update is news, a correction is an admitted error, a clarification means
 * nothing was wrong but the wording misled, and a retraction note says the
 * piece was withdrawn.
 *
 * `bumps_modified` is the only thing that touches `posts.last_modified_at`, and
 * only for entries that actually changed the facts. A clarification must not
 * move the article's "Updated" date.
 *
 * Everything here is feature-detected: a deploy that lands before
 * docs/sql/reader-54.sql shows nothing rather than a 500.
 */
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"

export type UpdateKind = "update" | "correction" | "clarification" | "retraction_note"

export const UPDATE_KINDS: UpdateKind[] = ["update", "correction", "clarification", "retraction_note"]

/** Kinds that move the article's "Updated" date. */
export const BUMPING_KINDS: UpdateKind[] = ["update", "correction", "retraction_note"]

export const UPDATE_SUMMARY_MAX = 140
export const UPDATE_TEXT_MAX = 4000

/** How long an entry stays editable before it becomes history. */
export const EDIT_WINDOW_MS = 10 * 60 * 1000

export type PostUpdate = {
  id: number
  postId: number
  kind: UpdateKind
  summary: string | null
  /** The strict inline-rich document: paragraphs, links, marks only. */
  bodyJson: unknown
  /** The same content as plain text, which is what search and RSS see. */
  bodyText: string
  pinned: boolean
  bumpsModified: boolean
  createdByType: "admin" | "contributor" | "system"
  createdBy: string | null
  createdAt: Date
  editedAt: Date | null
}

function missingTable(error: unknown): boolean {
  const code = (error as { code?: string } | null)?.code
  return code === "42P01" || /relation .* does not exist/i.test(String((error as Error)?.message ?? ""))
}

function mapRow(row: Record<string, unknown>): PostUpdate {
  return {
    id: Number(row.id),
    postId: Number(row.post_id),
    kind: String(row.kind) as UpdateKind,
    summary: row.summary === null || row.summary === undefined ? null : String(row.summary),
    bodyJson: row.body_json ?? { type: "doc", content: [] },
    bodyText: String(row.body_text ?? ""),
    pinned: Boolean(row.pinned),
    bumpsModified: Boolean(row.bumps_modified),
    createdByType: String(row.created_by_type ?? "admin") as PostUpdate["createdByType"],
    createdBy: row.created_by === null || row.created_by === undefined ? null : String(row.created_by),
    createdAt: new Date(String(row.created_at)),
    editedAt: row.edited_at === null || row.edited_at === undefined ? null : new Date(String(row.edited_at)),
  }
}

/** Turn an inline-rich document into the plain text stored beside it. */
export function documentText(doc: unknown): string {
  const parts: string[] = []
  const walk = (node: unknown) => {
    if (!node || typeof node !== "object") return
    const n = node as { type?: string; text?: string; content?: unknown[] }
    if (typeof n.text === "string" && (n.type === "text" || n.type === undefined)) parts.push(n.text)
    if (Array.isArray(n.content)) {
      for (const child of n.content) walk(child)
      if (n.type === "paragraph" || n.type === "heading") parts.push("\n")
    }
  }
  walk(doc)
  return parts.join("").replace(/\n{3,}/g, "\n\n").trim().slice(0, UPDATE_TEXT_MAX)
}

/**
 * The public log, newest first with pinned entries on top.
 *
 * `pinned` exists so a retraction note stays visible at the top of an old
 * article long after it was written.
 */
export async function listPostUpdates(
  postId: number,
  options: { limit?: number; includeHidden?: boolean } = {},
): Promise<PostUpdate[]> {
  const limit = Math.min(Math.max(options.limit ?? 50, 1), 100)
  try {
    const rows = await sql`
      SELECT id, post_id, kind, summary, body_json, body_text, pinned, bumps_modified,
             created_by_type, created_by, created_at, edited_at
        FROM post_updates
       WHERE post_id = ${postId}::int
         AND (${Boolean(options.includeHidden)}::boolean OR hidden_at IS NULL)
       ORDER BY pinned DESC, created_at DESC
       LIMIT ${limit}::int
    `
    return (rows as Record<string, unknown>[]).map(mapRow)
  } catch (error) {
    if (missingTable(error)) return []
    logOnce("post-updates-list", error)
    return []
  }
}

/** The newest few entries across every article, for the admin log screen. */
export async function recentPostUpdates(limit = 40): Promise<(PostUpdate & { title: string; slug: string })[]> {
  try {
    const rows = await sql`
      SELECT u.id, u.post_id, u.kind, u.summary, u.body_json, u.body_text, u.pinned,
             u.bumps_modified, u.created_by_type, u.created_by, u.created_at, u.edited_at,
             p.title, p.slug
        FROM post_updates u
        JOIN posts p ON p.id = u.post_id
       ORDER BY u.created_at DESC
       LIMIT ${Math.min(limit, 100)}::int
    `
    return (rows as Record<string, unknown>[]).map((row) => ({
      ...mapRow(row),
      title: String(row.title ?? ""),
      slug: String(row.slug ?? ""),
    }))
  } catch (error) {
    if (missingTable(error)) return []
    logOnce("post-updates-recent", error)
    return []
  }
}

export type AddUpdateInput = {
  postId: number
  kind: UpdateKind
  summary?: string | null
  bodyJson: unknown
  createdByType?: "admin" | "contributor" | "system"
  createdBy: string | null
  pinned?: boolean
  /** Defaults to "the kinds that changed the facts". */
  bumpsModified?: boolean
}

export type AddUpdateResult =
  | { ok: true; update: PostUpdate }
  | { ok: false; reason: "missing_table" | "invalid" | "failed"; message?: string }

/**
 * Append an entry.
 *
 * Two statements, in this order: the log row, then the article's modified date.
 * The date only moves for kinds that changed the facts, and never backwards.
 */
export async function addPostUpdate(input: AddUpdateInput): Promise<AddUpdateResult> {
  const kind = UPDATE_KINDS.includes(input.kind) ? input.kind : null
  if (!kind) return { ok: false, reason: "invalid", message: "Unknown kind" }

  const summary = input.summary ? String(input.summary).trim().slice(0, UPDATE_SUMMARY_MAX) : null
  const bodyText = documentText(input.bodyJson)
  if (!bodyText && !summary) return { ok: false, reason: "invalid", message: "Nothing to record" }

  const bumps = input.bumpsModified ?? BUMPING_KINDS.includes(kind)

  try {
    const rows = (await sql`
      INSERT INTO post_updates (post_id, kind, summary, body_json, body_text, pinned,
                                bumps_modified, created_by_type, created_by)
      VALUES (${input.postId}::int,
              ${kind}::text,
              ${summary}::text,
              ${JSON.stringify(input.bodyJson ?? { type: "doc", content: [] })}::jsonb,
              ${bodyText}::text,
              ${Boolean(input.pinned)}::boolean,
              ${bumps}::boolean,
              ${input.createdByType ?? "admin"}::text,
              ${input.createdBy}::text)
      RETURNING id, post_id, kind, summary, body_json, body_text, pinned, bumps_modified,
                created_by_type, created_by, created_at, edited_at
    `) as Record<string, unknown>[]

    const row = rows[0]
    if (!row) return { ok: false, reason: "failed", message: "The entry was not written" }

    if (bumps) {
      await sql`
        UPDATE posts
           SET last_modified_at = GREATEST(COALESCE(last_modified_at, published_at, now()), now())
         WHERE id = ${input.postId}::int
      `
    }

    return { ok: true, update: mapRow(row) }
  } catch (error) {
    if (missingTable(error)) return { ok: false, reason: "missing_table" }
    logOnce("post-updates-add", error)
    return { ok: false, reason: "failed", message: "The entry could not be saved" }
  }
}

export type EditUpdateResult =
  | { ok: true; update: PostUpdate }
  | { ok: false; reason: "missing_table" | "not_found" | "too_late" | "failed" }

/**
 * Fix a typo in an entry written moments ago.
 *
 * The ten-minute window is deliberate: after that the log is history, and the
 * way to change it is to append another entry, never to rewrite what readers
 * already saw.
 */
export async function editPostUpdate(input: {
  id: number
  summary?: string | null
  bodyJson: unknown
}): Promise<EditUpdateResult> {
  const bodyText = documentText(input.bodyJson)
  const summary = input.summary ? String(input.summary).trim().slice(0, UPDATE_SUMMARY_MAX) : null

  try {
    const rows = (await sql`
      UPDATE post_updates
         SET summary = ${summary}::text,
             body_json = ${JSON.stringify(input.bodyJson ?? { type: "doc", content: [] })}::jsonb,
             body_text = ${bodyText}::text,
             edited_at = now()
       WHERE id = ${input.id}::int
         AND created_at > now() - interval '10 minutes'
      RETURNING id, post_id, kind, summary, body_json, body_text, pinned, bumps_modified,
                created_by_type, created_by, created_at, edited_at
    `) as Record<string, unknown>[]

    const row = rows[0]
    if (row) return { ok: true, update: mapRow(row) }

    const exists = (await sql`
      SELECT 1 FROM post_updates WHERE id = ${input.id}::int LIMIT 1
    `) as Record<string, unknown>[]
    return { ok: false, reason: exists.length ? "too_late" : "not_found" }
  } catch (error) {
    if (missingTable(error)) return { ok: false, reason: "missing_table" }
    logOnce("post-updates-edit", error)
    return { ok: false, reason: "failed" }
  }
}

/** Whether the log exists yet, so the studio can explain instead of failing. */
export async function correctionsAvailable(): Promise<boolean> {
  try {
    await sql`SELECT 1 FROM post_updates LIMIT 1`
    return true
  } catch (error) {
    if (missingTable(error)) return false
    logOnce("post-updates-available", error)
    return false
  }
}
