"use server"

/**
 * Scheduling, embargoes and breaking news.
 *
 * Prompt 54 Part 4.3 and 4.5. Every action here is admin-only, returns a plain
 * result rather than throwing at the editor, and records what it did: a
 * schedule, an embargo or a lift is a fact about the article that a reader or a
 * colleague may later ask about.
 *
 * The write itself still goes through `publishDocument`; nothing in this file
 * writes to `posts` except to stamp the breaking badge on an article that the
 * publisher has just created.
 */
import { revalidatePath } from "next/cache"
import { requireAdminSession } from "@/lib/contributors/session"
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { describeSchedule, parseScheduleInput } from "@/lib/studio/schedule"
import { publishDocument } from "@/lib/studio/publish-document"
import { slugifyTitle } from "@/lib/news/slug"
import { checkMentions, syncMentions } from "@/lib/studio/mentions"

export type ScheduleResult = { ok: true; when: string } | { ok: false; error: string }

async function readSubmission(submissionId: number) {
  const rows = (await sql`
    SELECT s.id, s.title, s.slug, s.excerpt, s.content_md, s.content_json, s.category,
           s.tags, s.read_time_override, s.status, s.embargo_until, s.contributor_id,
           s.cover_alt, s.cover_credit, s.seo_title, s.seo_description,
           c.display_name
      FROM contributor_submissions s
      LEFT JOIN contributors c ON c.id = s.contributor_id
     WHERE s.id = ${submissionId}::int
     LIMIT 1
  `) as unknown as {
    id: number
    title: string | null
    slug: string | null
    excerpt: string | null
    content_md: string | null
    content_json: unknown
    category: string | null
    tags: string[] | null
    read_time_override: number | null
    status: string
    embargo_until: string | null
    contributor_id: number | null
    display_name: string | null
    cover_alt: string | null
    cover_credit: string | null
    seo_title: string | null
    seo_description: string | null
  }[]
  return rows[0] ?? null
}

export async function scheduleDocumentAction(input: {
  submissionId: number
  date: string
  time: string
  timezone?: string
}): Promise<ScheduleResult> {
  await requireAdminSession()
  const submissionId = Number(input.submissionId)
  if (!Number.isInteger(submissionId) || submissionId <= 0) return { ok: false, error: "Unknown article." }

  const parsed = parseScheduleInput({ date: input.date, time: input.time, timezone: input.timezone })
  if (!parsed.ok) {
    const message =
      parsed.reason === "too_soon"
        ? "Pick a time at least two minutes from now."
        : parsed.reason === "bad_timezone"
          ? "That timezone is not one we know."
          : "That date and time could not be read."
    return { ok: false, error: message }
  }

  const submission = await readSubmission(submissionId)
  if (!submission) return { ok: false, error: "Unknown article." }

  const embargoAt = submission.embargo_until ? new Date(submission.embargo_until) : null
  if (embargoAt && parsed.at.getTime() < embargoAt.getTime()) {
    return { ok: false, error: `This article is under embargo until ${describeSchedule(embargoAt, parsed.timezone).local}.` }
  }

  await sql`
    UPDATE contributor_submissions
       SET status = 'scheduled',
           scheduled_for = ${parsed.at}::timestamptz,
           scheduled_tz = ${parsed.timezone}::text,
           version = version + 1
     WHERE id = ${submissionId}::int
  `
  await sql`
    INSERT INTO workflow_transitions (submission_id, from_status, to_status, actor_type, actor_name, note)
    VALUES (${submissionId}::int, ${submission.status}::text, 'scheduled', 'admin', 'admin',
            ${`Scheduled for ${describeSchedule(parsed.at, parsed.timezone).local} (${describeSchedule(parsed.at, parsed.timezone).utc}).`}::text)
  `
  revalidatePath("/admin/schedule")
  revalidatePath(`/admin/submissions/${submissionId}`)
  revalidatePath("/contributor")
  return { ok: true, when: describeSchedule(parsed.at, parsed.timezone).local }
}

export async function unscheduleDocumentAction(input: { submissionId: number }): Promise<ScheduleResult> {
  await requireAdminSession()
  const submissionId = Number(input.submissionId)
  if (!Number.isInteger(submissionId) || submissionId <= 0) return { ok: false, error: "Unknown article." }

  const rows = (await sql`
    UPDATE contributor_submissions
       SET status = 'approved', scheduled_for = NULL, version = version + 1
     WHERE id = ${submissionId}::int AND status = 'scheduled'
    RETURNING id
  `) as unknown as { id: number }[]
  if (rows.length === 0) return { ok: false, error: "That article is not scheduled." }

  await sql`
    INSERT INTO workflow_transitions (submission_id, from_status, to_status, actor_type, actor_name, note)
    VALUES (${submissionId}::int, 'scheduled'::text, 'approved'::text, 'admin', 'admin', 'Schedule cleared.'::text)
  `
  revalidatePath("/admin/schedule")
  revalidatePath(`/admin/submissions/${submissionId}`)
  return { ok: true, when: "" }
}

export async function setEmbargoAction(input: {
  submissionId: number
  date: string
  time: string
  timezone?: string
  note: string
}): Promise<ScheduleResult> {
  await requireAdminSession()
  const submissionId = Number(input.submissionId)
  const note = (input.note ?? "").trim()
  if (!Number.isInteger(submissionId) || submissionId <= 0) return { ok: false, error: "Unknown article." }
  if (!note) return { ok: false, error: "An embargo needs a note saying who asked for it." }

  const parsed = parseScheduleInput({ date: input.date, time: input.time, timezone: input.timezone })
  if (!parsed.ok) return { ok: false, error: "That embargo time could not be read." }

  await sql`
    UPDATE contributor_submissions
       SET embargo_until = ${parsed.at}::timestamptz,
           embargo_note = ${note}::text,
           version = version + 1
     WHERE id = ${submissionId}::int
  `
  revalidatePath(`/admin/submissions/${submissionId}`)
  revalidatePath("/admin/schedule")
  return { ok: true, when: describeSchedule(parsed.at, parsed.timezone).local }
}

export async function liftEmbargoAction(input: { submissionId: number; reason: string }): Promise<ScheduleResult> {
  await requireAdminSession()
  const submissionId = Number(input.submissionId)
  const reason = (input.reason ?? "").trim()
  if (!Number.isInteger(submissionId) || submissionId <= 0) return { ok: false, error: "Unknown article." }
  if (!reason) return { ok: false, error: "Lifting an embargo needs a recorded reason." }

  const rows = (await sql`
    UPDATE contributor_submissions
       SET embargo_until = NULL, embargo_note = NULL, version = version + 1
     WHERE id = ${submissionId}::int AND embargo_until IS NOT NULL
    RETURNING id
  `) as unknown as { id: number }[]
  if (rows.length === 0) return { ok: false, error: "There is no embargo on this article." }

  await sql`
    INSERT INTO workflow_transitions (submission_id, from_status, to_status, actor_type, actor_name, note)
    SELECT ${submissionId}::int, status, status, 'admin', 'admin', ${`Embargo lifted: ${reason}`}::text
      FROM contributor_submissions WHERE id = ${submissionId}::int
  `
  revalidatePath(`/admin/submissions/${submissionId}`)
  return { ok: true, when: "" }
}

export async function publishBreakingAction(input: { submissionId: number }): Promise<ScheduleResult> {
  await requireAdminSession()
  const submissionId = Number(input.submissionId)
  if (!Number.isInteger(submissionId) || submissionId <= 0) return { ok: false, error: "Unknown article." }

  const submission = await readSubmission(submissionId)
  if (!submission) return { ok: false, error: "Unknown article." }

  const result = await publishDocument({
    submissionId,
    fromStatuses: ["draft", "in_review", "submitted", "approved", "scheduled", "changes_requested"],
    // Breaking news is the one path allowed past an embargo, and it is admin-only.
    embargoOverride: true,
    values: {
      slugBase: submission.slug || submission.title || "untitled",
      title: submission.title || "Untitled",
      excerpt: submission.excerpt ?? "",
      content: submission.content_md ?? "",
      category: submission.category || "News",
      tags: submission.tags ?? [],
      author: submission.display_name || "OtakuNaija Staff",
      readTime: Number(submission.read_time_override ?? 3),
      contentJson: submission.content_json ?? null,
      coverAlt: submission.cover_alt ?? null,
      coverCredit: submission.cover_credit ?? null,
      seoTitle: submission.seo_title ?? null,
      seoDescription: submission.seo_description ?? null,
    },
    actorType: "admin",
    actorName: "admin",
  })

  if (!result.ok) return { ok: false, error: "That article could not be published from its current state." }

  // Six hours of badge, then it stops being breaking on its own.
  await sql`
    UPDATE posts SET breaking_until = now() + interval '6 hours' WHERE id = ${result.postId}::int
  `

  const doc = submission.content_json ?? null
  try {
    const check = await checkMentions(doc)
    await syncMentions("post", result.postId, check.mentions)
  } catch (error) {
    logOnce("breaking-mentions", error)
  }

  revalidatePath(`/blog/${result.slug}`)
  revalidatePath("/blog")
  revalidatePath("/")
  return { ok: true, when: result.slug }
}

/**
 * An admin draft (prompt 54 Part 4.2).
 *
 * Admin articles used to write their `posts` row the moment the editor opened,
 * which meant an admin article had no draft state at all and "unpublish" was a
 * delete. A draft now lives in the same submissions table the contributors use,
 * with `author_kind = 'admin'` and no contributor behind it, and it reaches
 * `posts` only when publishDocument() is called.
 */
export async function createAdminDraftAction(input: {
  title: string
}): Promise<{ ok: true; id: number } | { ok: false; error: string }> {
  await requireAdminSession()
  const title = (input.title ?? "").trim().slice(0, 200)
  if (!title) return { ok: false, error: "A draft needs a title." }

  const slug = `${slugifyTitle(title) || "draft"}-${Date.now().toString(36)}`
  const rows = (await sql`
    INSERT INTO contributor_submissions
      (contributor_id, author_kind, title, slug, status, content_json)
    VALUES
      (NULL, 'admin'::text, ${title}::text, ${slug}::text, 'draft'::text,
       '{"type":"doc","content":[]}'::jsonb)
    RETURNING id
  `) as unknown as { id: number }[]

  const row = rows[0]
  if (!row) return { ok: false, error: "The draft could not be created." }

  await sql`
    INSERT INTO workflow_transitions (submission_id, from_status, to_status, actor_type, actor_name, note)
    VALUES (${row.id}::int, 'draft'::text, 'draft'::text, 'admin', 'admin', 'Admin draft created.'::text)
  `
  revalidatePath("/admin/drafts")
  return { ok: true, id: Number(row.id) }
}
