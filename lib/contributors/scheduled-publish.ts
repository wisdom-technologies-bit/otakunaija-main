/**
 * The publisher: an approved piece whose time has come.
 *
 * Prompt 54 Part 4.4. `approveAndPublish` is the human path and only accepts a
 * submission a person is reviewing. This is the clock's path: one submission,
 * already approved and scheduled, whose `scheduled_for` has passed.
 *
 * Both paths now go through `publishDocument`, which is the only code that
 * writes to `posts`. This module is the thin wrapper the cron calls: it adds
 * the due check and the mention sync, nothing else.
 */
import { sql } from "@/lib/db"
import { logOnce } from "@/lib/log-once"
import { checkMentions, syncMentions } from "@/lib/studio/mentions"
import { publishDocument } from "@/lib/studio/publish-document"
import { dispatchPostEvent } from "@/lib/studio/webhooks"

export type ScheduledPublishOutcome =
  | { ok: true; postId: number; slug: string }
  | { ok: false; reason: "not_due" | "not_found" | "slug_failed" | "not_publishable" }

type DueRow = {
  id: number
  title: string | null
  slug: string | null
  excerpt: string | null
  content_md: string | null
  content_json: unknown
  category: string | null
  tags: string[] | null
  display_name: string | null
  read_time_override: number | null
  cover_alt: string | null
  cover_credit: string | null
  seo_title: string | null
  seo_description: string | null
}

export async function publishScheduledSubmission(
  submissionId: number,
  options: { now?: Date } = {},
): Promise<ScheduledPublishOutcome> {
  const now = options.now ?? new Date()

  const found = (await sql`
    SELECT s.id, s.title, s.slug, s.excerpt, s.content_md, s.content_json,
           s.category, s.tags, s.read_time_override, c.display_name,
           s.cover_alt, s.cover_credit, s.seo_title, s.seo_description
      FROM contributor_submissions s
      LEFT JOIN contributors c ON c.id = s.contributor_id
     WHERE s.id = ${submissionId}::int
       AND s.status = 'scheduled'
       AND s.scheduled_for IS NOT NULL
       AND s.scheduled_for <= ${now}::timestamptz
     LIMIT 1
  `) as unknown as DueRow[]

  const submission = found[0]
  if (!submission) return { ok: false, reason: "not_due" }

  const result = await publishDocument({
    submissionId,
    fromStatuses: ["scheduled"],
    requireDue: true,
    now,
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
    actorType: "system",
    actorName: "publish-due",
  })

  if (!result.ok) {
    return { ok: false, reason: result.reason === "slug_failed" ? "slug_failed" : "not_publishable" }
  }

  const doc = submission.content_json ?? null
  if (doc) {
    const check = await checkMentions(doc)
    await syncMentions("post", result.postId, check.mentions).catch((error) => logOnce("mentions", error))
  } else {
    await syncMentions("post", result.postId, []).catch((error) => logOnce("mentions", error))
  }

  // Revalidation belongs to the caller: this also runs from the cron route and
  // from tests, where there is no request store to revalidate.
  void dispatchPostEvent({
    event: "post.published",
    postId: result.postId,
    slug: result.slug,
    title: submission.title ?? "Untitled",
    url: `${(process.env.NEXT_PUBLIC_SITE_URL ?? "https://otakunaija.name.ng").replace(/\/$/, "")}/blog/${result.slug}`,
    occurredAt: new Date().toISOString(),
  })
  return { ok: true, postId: result.postId, slug: result.slug }
}
