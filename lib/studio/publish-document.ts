/**
 * The one function that writes to `posts`.
 *
 * Prompt 54 Part 4.4. Manual publish, approve-and-publish and the scheduled
 * sweep all end up here, so there is exactly one place that can create or
 * refresh a public article. That is what makes the rules enforceable: one
 * guard, one audit row, one set of side effects.
 *
 * ATOMICITY. Neon's HTTP driver runs one statement per request, so the whole
 * publish is ONE statement built from data-modifying CTEs: the guard, the post
 * write (insert or refresh), the submission update and the audit row either all
 * happen or none do.
 *
 * IDEMPOTENCY. The guard requires the submission to still be in one of the
 * statuses this caller may publish from. After a publish the status is
 * `published`, so a second call for the same document matches nothing, writes
 * nothing and returns `not_publishable`. Two cron runs racing on one item are
 * safe for the same reason plus FOR UPDATE.
 *
 * CURRENCY. Every parameter inside COALESCE, jsonb_build_object or a CASE is
 * cast. An untyped parameter in those positions is what produced the 42P18
 * failure on "Submit for review".
 */
import { sql } from "@/lib/db"
import { pickUniqueSlug, slugifyTitle } from "@/lib/news/slug"

export type PublishDocumentValues = {
  slugBase: string
  title: string
  excerpt: string
  /** The derived markdown. `posts.content` stays markdown so search, RSS and
   *  the newsletter keep working exactly as before. */
  content: string
  /**
   * The canonical studio JSON (prompt 54 Part 4.4: "writes posts with
   * content_json + derived markdown"). Without this a studio article published
   * through the workflow would fall back to the legacy markdown renderer and
   * lose its infobox, timeline, citations and mentions.
   */
  contentJson?: unknown
  category: string
  tags: string[]
  author: string
  readTime: number
  editorNote?: string | null
  /** Part 2: the cover's own alt text and credit, copied from the submission. */
  coverAlt?: string | null
  coverCredit?: string | null
  /** Part 1.5: the editor's search title and description, when set. */
  seoTitle?: string | null
  seoDescription?: string | null
}

export type PublishDocumentInput = {
  submissionId: number
  /** The statuses this caller is allowed to publish from. */
  fromStatuses: string[]
  /** When true the item must also be due: scheduled_for <= now. */
  requireDue?: boolean
  /**
   * Part 4.3: an embargo blocks publishing before its time. Only a lifted
   * embargo (recorded with a reason) sets this, and the lift is what the audit
   * trail shows, not this flag.
   */
  embargoOverride?: boolean
  values: PublishDocumentValues
  actorType: "admin" | "system"
  actorName: string
  /**
   * The status the submission lands in. The human approval path keeps
   * `approved` because the contributor screens and the unpublish guard are
   * written against it; the clock's path uses `published`.
   */
  resultStatus?: "approved" | "published"
  /** The audit action name, which the contributor's history already shows. */
  eventAction?: string
  /** Recorded on the event so the history can say an editor changed the text. */
  editedByEditor?: boolean
  now?: Date
}

export type PublishDocumentResult =
  | { ok: true; postId: number; slug: string; created: boolean }
  | { ok: false; reason: "not_publishable" | "slug_failed" }

async function uniquePostSlug(base: string): Promise<string> {
  const root = slugifyTitle(base) || `post-${Date.now().toString(36)}`
  const rows = (await sql`
    SELECT slug FROM posts WHERE slug = ${root}::text OR slug LIKE ${`${root}-%`}::text
  `) as unknown as { slug: string }[]
  return pickUniqueSlug(root, rows.map((row) => row.slug))
}

/**
 * Publish one submission. The only writer of `posts` in the product.
 *
 * The caller owns everything after the commit: mention sync, revalidation,
 * notifications, IndexNow. Those are deliberately outside the transaction so a
 * slow revalidation cannot hold a row lock.
 */
export async function publishDocument(input: PublishDocumentInput): Promise<PublishDocumentResult> {
  const now = input.now ?? new Date()
  const slug = await uniquePostSlug(input.values.slugBase || input.values.title)
  if (!slug) return { ok: false, reason: "slug_failed" }

  const rows = (await sql`
    WITH target AS (
      SELECT s.id, s.post_id
        FROM contributor_submissions s
       WHERE s.id = ${input.submissionId}::int
         AND s.status = ANY(string_to_array(${input.fromStatuses.join(",")}::text, ','::text))
         AND (
           ${input.embargoOverride === true}::boolean
           OR s.embargo_until IS NULL
           OR s.embargo_until <= ${now}::timestamptz
         )
         AND (
           ${input.requireDue === true}::boolean = false
           OR (scheduled_for IS NOT NULL AND scheduled_for <= ${now}::timestamptz)
         )
       FOR UPDATE
    ), refreshed AS (
      -- A document that was live before (unpublished, then re-approved) is
      -- updated in place so its address and its reader history survive.
      UPDATE posts p
         SET title = ${input.values.title}::text,
             excerpt = ${input.values.excerpt}::text,
             content = ${input.values.content}::text,
             category = ${input.values.category}::text,
             author = ${input.values.author}::text,
             tags = ${input.values.tags}::text[],
             read_time = ${input.values.readTime}::int,
             content_json = ${input.values.contentJson == null ? null : JSON.stringify(input.values.contentJson)}::jsonb,
             cover_alt = ${input.values.coverAlt ?? null}::text,
             cover_credit = ${input.values.coverCredit ?? null}::text,
             seo_title = ${input.values.seoTitle ?? null}::text,
             seo_description = ${input.values.seoDescription ?? null}::text,
             published_at = ${now}::timestamptz,
             last_modified_at = ${now}::timestamptz,
             archived_at = NULL,
             archive_reason = NULL
        FROM target t
       WHERE p.id = t.post_id
      RETURNING p.id, p.slug, false AS created
    ), created AS (
      INSERT INTO posts
        (slug, title, excerpt, content, content_json, cover_image, cover_alt,
         cover_credit, seo_title, seo_description, category, author, tags,
         featured, trending, read_time, contributor_id, submission_id,
         published_at, last_modified_at)
      SELECT ${slug}::text,
             ${input.values.title}::text,
             ${input.values.excerpt}::text,
             ${input.values.content}::text,
             ${input.values.contentJson == null ? null : JSON.stringify(input.values.contentJson)}::jsonb,
             s.cover_image,
             ${input.values.coverAlt ?? null}::text,
             ${input.values.coverCredit ?? null}::text,
             ${input.values.seoTitle ?? null}::text,
             ${input.values.seoDescription ?? null}::text,
             ${input.values.category}::text,
             ${input.values.author}::text,
             ${input.values.tags}::text[],
             false,
             false,
             ${input.values.readTime}::int,
             s.contributor_id,
             s.id,
             ${now}::timestamptz,
             ${now}::timestamptz
        FROM contributor_submissions s
        JOIN target t ON t.id = s.id
       WHERE t.post_id IS NULL
      RETURNING id, slug, true AS created
    ), written AS (
      SELECT id, slug, created FROM refreshed
      UNION ALL
      SELECT id, slug, created FROM created
    ), updated_submission AS (
      UPDATE contributor_submissions s
         SET status = ${input.resultStatus ?? "published"}::text,
             post_id = (SELECT id FROM written),
             scheduled_for = NULL,
             title = ${input.values.title}::text,
             excerpt = ${input.values.excerpt}::text,
             content_md = ${input.values.content}::text,
             category = ${input.values.category}::text,
             tags = ${input.values.tags}::text[],
             editor_note = ${input.values.editorNote ?? null}::text,
             version = s.version + 1
        FROM written
       WHERE s.id = ${input.submissionId}::int
      RETURNING s.id
    ), event AS (
      INSERT INTO contributor_submission_events (submission_id, actor_type, actor, action, detail)
      SELECT ${input.submissionId}::int,
             ${input.actorType}::text,
             ${input.actorName}::text,
             ${input.eventAction ?? "published"}::text,
             jsonb_build_object(
               'post_id', (SELECT id FROM written),
               'slug', (SELECT slug FROM written),
               'created', (SELECT created FROM written),
               'edited_by_editor', ${input.editedByEditor === true}::boolean
             )
       WHERE EXISTS (SELECT 1 FROM updated_submission)
    ), audit AS (
      INSERT INTO workflow_transitions (submission_id, from_status, to_status, actor_type, actor_name, note)
      SELECT ${input.submissionId}::int,
             s.status,
             ${input.resultStatus ?? "published"}::text,
             ${input.actorType}::text,
             ${input.actorName}::text,
             'Published from the editor.'::text
        FROM contributor_submissions s
       WHERE s.id = ${input.submissionId}::int
         AND EXISTS (SELECT 1 FROM updated_submission)
    )
    SELECT id AS post_id, slug, created FROM written
  `) as unknown as { post_id: number; slug: string; created: boolean }[]

  const row = rows[0]
  if (!row) return { ok: false, reason: "not_publishable" }
  return { ok: true, postId: Number(row.post_id), slug: String(row.slug), created: Boolean(row.created) }
}
