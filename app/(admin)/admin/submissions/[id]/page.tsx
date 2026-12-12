import type { Metadata } from "next"
import Link from "next/link"
import Image from "next/image"
import { notFound } from "next/navigation"
import { WorkflowPanel } from "@/components/admin/workflow-panel"
import { requireAdminSession } from "@/lib/contributors/session"
import { getSubmissionDetail } from "@/lib/contributors/admin-queries"
import { listSubmissionEvents } from "@/lib/contributors/repo"
import { SubmissionReviewActions } from "@/components/admin/submission-review"
import { ContributorMarkdown } from "@/components/contributors/contributor-markdown"
import { BLOG_CATEGORIES } from "@/lib/posts"
import { TRUST_LEVEL_LABELS, type TrustLevel } from "@/lib/contributors/constants"
import { resolveReadTime } from "@/lib/studio/read-time"
import { runChecks } from "@/lib/studio/checks"
import { markdownToDoc } from "@/lib/studio/serialize-markdown"
import { normalizeStoredDoc } from "@/lib/studio/normalize"
import { slugifyTitle } from "@/lib/news/slug"
import { SocialPreview } from "@/components/studio/editor/social-preview"
import { diffLines, diffSummary } from "@/lib/contributors/diff"
import { collectExternalLinks } from "@/lib/studio/link-extract"
import { cachedLinksFor, verdictFor } from "@/lib/studio/link-checks-store"
import { runLinkCheckAction } from "@/app/actions/studio-admin"
import { formatDate } from "@/lib/posts"
import { cn } from "@/lib/utils"
import { CommentsPanel } from "@/components/studio/review/comments-panel"
import { listComments } from "@/lib/contributors/comments"

export const metadata = { title: "Review submission" }
export const dynamic = "force-dynamic"

export default async function AdminSubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const adminSession = await requireAdminSession()
  const { id } = await params
  const submissionId = Number(id)
  if (!Number.isInteger(submissionId) || submissionId <= 0) notFound()

  const detail = await getSubmissionDetail(submissionId)
  if (!detail) notFound()

  const { submission, contributor, livePost } = detail
  const events = await listSubmissionEvents(submission.id)
  // Inline review comments (prompt 54, Part 1.2). The admin session is already
  // required at the top of this page; the query filters by that identity.
  const comments = await listComments(submission.id, { role: "admin", email: adminSession.email })
  const similarity = submission.similarity
  const canReview = submission.status === "submitted" || submission.status === "changes_requested"
  const readMinutes = resolveReadTime(submission.word_count, submission.read_time_override ?? null)
  const diff = livePost ? diffLines(livePost.content, submission.content_md) : null
  const summary = diff ? diffSummary(diff) : null

  /*
   * The same rules the editor ran, run again on the server. A reviewer should
   * see what the contributor saw, but recomputed: the client's report is not
   * trusted, and a submission can arrive from an older build.
   */
  const doc = submission.content_json
    ? normalizeStoredDoc(submission.content_json)
    : markdownToDoc(submission.content_md ?? "")
  const bodyLinks = collectExternalLinks(doc as never).map((link) => link.href)
  const cachedLinks = submission.post_id ? await cachedLinksFor(submission.post_id, bodyLinks) : []
  const linkVerdict = verdictFor(bodyLinks, cachedLinks)

  const report = runChecks(doc as never, {
    title: submission.title ?? "",
    excerpt: submission.excerpt ?? "",
    category: submission.category ?? "",
    tags: submission.tags ?? [],
    coverImage: submission.cover_image ?? "",
    coverAlt: "",
    coverCredit: submission.cover_credit ?? "",
    sources: submission.sources ?? [],
    role: "admin",
  })

  return (
    <div className="space-y-6">
      <WorkflowPanel
        submissionId={submission.id}
        status={submission.status}
        scheduledFor={submission.scheduled_for ? new Date(submission.scheduled_for).toISOString() : null}
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            {submission.post_id ? "Edit of a live post" : "New submission"} · {submission.status.replace("_", " ")}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold md:text-3xl">{submission.title || "Untitled"}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {submission.word_count} words · {readMinutes} min read
            {submission.read_time_override ? " (set by the writer)" : ""} ·{" "}
            {submission.category ?? "no category"} ·{" "}
            {submission.submitted_at ? `submitted ${formatDate(submission.submitted_at)}` : "not submitted"}
          </p>
          {(submission.tags ?? []).length > 0 ? (
            <ul className="mt-2 flex flex-wrap gap-1.5" aria-label="Tags">
              {(submission.tags ?? []).map((tag) => (
                <li key={tag} className="rounded-full bg-primary/12 px-2 py-0.5 text-[11px] font-medium text-primary">
                  #{tag}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">No tags</p>
          )}
        </div>
        <Link href="/admin/submissions" className="text-xs font-medium text-primary underline underline-offset-2">
          Back to the queue
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Preview (exactly as it will render)
            </h2>
            <div className="mt-4">
              {submission.cover_image ? (
                <div className="relative mb-4 aspect-[16/9] overflow-hidden rounded-lg border border-border">
                  <Image src={submission.cover_image} alt="" fill sizes="800px" className="object-cover" />
                </div>
              ) : null}
              <p className="text-sm text-muted-foreground">{submission.cover_credit ? `Cover: ${submission.cover_credit}` : "No cover credit"}</p>
              <h3 className="mt-4 font-display text-xl font-bold">{submission.title}</h3>
              <p className="mt-1 text-sm text-muted-foreground">{submission.excerpt}</p>
              <p className="mt-2 text-xs text-muted-foreground">
                {readMinutes} min read
                {(submission.tags ?? []).length > 0 ? ` · ${(submission.tags ?? []).map((tag) => `#${tag}`).join(" ")}` : ""}
              </p>
              <div
                id="submission-document"
                className="prose-anime prose prose-invert mt-4 max-w-none prose-sm md:prose-base"
              >
                <ContributorMarkdown markdown={submission.content_md} />
              </div>
            </div>
          </section>

          <CommentsPanel
            submissionId={submission.id}
            role="admin"
            rootSelector="#submission-document"
            comments={comments.map((comment) => ({
              id: comment.id,
              anchor: { quote: comment.anchor.quote },
              authorType: comment.authorType,
              authorName: comment.authorName,
              body: comment.body,
              parentId: comment.parentId,
              resolvedAt: comment.resolvedAt ? comment.resolvedAt.toISOString() : null,
              createdAt: comment.createdAt.toISOString(),
            }))}
          />

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Guardrails ({report.blocking.length} blocking)
            </h2>
            {report.findings.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">Nothing to flag. This can publish as it stands.</p>
            ) : (
              <ul className="mt-3 space-y-1.5 text-sm">
                {report.findings.map((finding, index) => (
                  <li
                    key={`${finding.id}-${index}`}
                    className={cn(
                      "rounded-md border px-2.5 py-2",
                      finding.severity === "block"
                        ? "border-red-500/40 bg-red-500/10"
                        : finding.severity === "warn"
                          ? "border-orange-500/40 bg-orange-500/10"
                          : "border-border bg-muted/30",
                    )}
                  >
                    <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                      {finding.severity}
                    </span>{" "}
                    {finding.message}
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Links
            </h2>
            <p className="mt-2 text-sm">
              {linkVerdict.state === "none" ? (
                <span className="text-muted-foreground">This article has no outside links.</span>
              ) : linkVerdict.state === "never" ? (
                <span className="text-muted-foreground">
                  Never checked ({linkVerdict.total} link{linkVerdict.total === 1 ? "" : "s"}).
                </span>
              ) : linkVerdict.state === "broken" ? (
                <span className="font-medium text-destructive">
                  {linkVerdict.broken.length} broken of {linkVerdict.total}.
                </span>
              ) : linkVerdict.state === "unverified" ? (
                <span className="text-amber-600 dark:text-amber-400">
                  {linkVerdict.checked} of {linkVerdict.total} checked; the rest have never been checked.
                </span>
              ) : (
                <span className="text-emerald-600 dark:text-emerald-400">All {linkVerdict.total} links answered.</span>
              )}
              {linkVerdict.lastCheckedAt ? (
                <span className="text-muted-foreground"> Last checked {formatDate(linkVerdict.lastCheckedAt)}.</span>
              ) : null}
            </p>
            {linkVerdict.broken.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs">
                {linkVerdict.broken.map((row) => (
                  <li key={row.url} className="break-all">
                    <span className="font-medium text-destructive">{row.status || "no answer"}</span>{" "}
                    <span className="text-muted-foreground">{row.url}</span>
                  </li>
                ))}
              </ul>
            ) : null}
            {submission.post_id && bodyLinks.length > 0 ? (
              <form action={runLinkCheckAction} className="mt-3">
                <input type="hidden" name="postId" value={submission.post_id} />
                <button
                  type="submit"
                  className="studio-tap rounded-md border border-border px-2.5 py-1.5 text-sm"
                >
                  Check now
                </button>
                <span className="ml-2 text-[11px] text-muted-foreground">
                  At most one sweep a minute. The nightly cron does this on its own.
                </span>
              </form>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">
                Link results are kept per published article, so this appears once the piece is live.
              </p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <SocialPreview
              title={submission.title ?? ""}
              excerpt={submission.excerpt ?? ""}
              slug={livePost?.slug ?? slugifyTitle(submission.title ?? "")}
              coverImage={submission.cover_image ?? null}
            />
          </section>

          {diff ? (
            <section className="rounded-xl border border-border bg-card p-5">
              <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
                Changes to the live post ({summary?.added ?? 0} added, {summary?.removed ?? 0} removed)
              </h2>
              <div className="mt-3 max-h-96 overflow-auto rounded-md border border-border bg-background font-mono text-xs">
                {diff.map((row, index) => (
                  <div
                    key={index}
                    className={cn(
                      "whitespace-pre-wrap px-2 py-0.5",
                      row.type === "added" && "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                      row.type === "removed" && "bg-destructive/10 text-destructive line-through",
                      row.type === "same" && "text-foreground/60",
                    )}
                  >
                    {row.text || " "}
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Similarity report (signals, not verdicts)
            </h2>
            <div className="mt-3 space-y-3 text-sm">
              <div>
                <p className="font-medium">Title</p>
                {similarity?.titleMatches?.length ? (
                  <ul className="mt-1 space-y-1 text-xs text-foreground/75">
                    {similarity.titleMatches.map((match) => (
                      <li key={`${match.kind}-${match.id}`}>
                        {match.score} · {match.kind} #{match.id}: {match.title}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No close title found.</p>
                )}
              </div>
              <div>
                <p className="font-medium">Body</p>
                {similarity?.bodyMatches?.length ? (
                  <ul className="mt-1 space-y-1 text-xs text-foreground/75">
                    {similarity.bodyMatches.map((match) => (
                      <li key={`${match.kind}-${match.id}`}>
                        {match.score} · {match.kind} #{match.id}: {match.title}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">No close body match in the last 400 posts and submissions.</p>
                )}
              </div>
              <div>
                <p className="font-medium">Listed source</p>
                {similarity?.sourceCopy ? (
                  <p className="text-xs text-foreground/75">
                    {similarity.sourceCopy.checked
                      ? `${similarity.sourceCopy.score} overlap with ${similarity.sourceCopy.url}`
                      : `Not checked: ${similarity.sourceCopy.note ?? "could not read the source"} (${similarity.sourceCopy.url})`}
                  </p>
                ) : (
                  <p className="text-xs text-muted-foreground">No source link given.</p>
                )}
              </div>
              <div>
                <p className="font-medium">Patterns</p>
                {similarity?.patterns?.length ? (
                  <ul className="mt-1 space-y-1 text-xs text-foreground/75">
                    {similarity.patterns.map((pattern) => (
                      <li key={pattern.code}>
                        {pattern.code}: {pattern.detail}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-xs text-muted-foreground">Nothing flagged.</p>
                )}
              </div>
            </div>
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Sources
            </h2>
            {submission.sources && submission.sources.length > 0 ? (
              <ul className="mt-2 space-y-1 text-sm">
                {submission.sources.map((source) => (
                  <li key={source.url}>
                    <a
                      href={source.url}
                      target="_blank"
                      rel="noopener nofollow ugc"
                      className="text-primary underline underline-offset-2"
                    >
                      {source.label || source.url}
                    </a>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-2 text-xs text-muted-foreground">No sources listed.</p>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              History
            </h2>
            <ol className="mt-2 space-y-1.5 text-xs text-foreground/75">
              {events.map((event) => (
                <li key={event.id}>
                  {formatDate(event.created_at)} · {event.actor_type}
                  {event.actor ? ` (${event.actor})` : ""} · {event.action}
                </li>
              ))}
            </ol>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Contributor
            </h2>
            <div className="mt-3 flex items-center gap-3">
              <div className="relative h-10 w-10 overflow-hidden rounded-full border border-border bg-muted">
                {contributor.avatar_url ? (
                  <Image src={contributor.avatar_url} alt="" fill sizes="40px" className="object-cover" />
                ) : null}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{contributor.display_name}</p>
                <p className="truncate text-xs text-muted-foreground">{contributor.email}</p>
              </div>
            </div>
            <p className="mt-2 text-xs text-muted-foreground">
              {TRUST_LEVEL_LABELS[(contributor.trust_level as TrustLevel) ?? 0]} · {contributor.status}
            </p>
            {contributor.bio ? <p className="mt-2 text-xs text-foreground/70">{contributor.bio}</p> : null}
            <Link
              href={`/admin/contributors/${contributor.id}`}
              className="mt-3 inline-block text-xs font-medium text-primary underline underline-offset-2"
            >
              Manage this contributor
            </Link>
          </section>

          {canReview ? (
            <SubmissionReviewActions submission={submission} categories={BLOG_CATEGORIES} canReview={canReview} />
          ) : (
            <section className="rounded-xl border border-border bg-card p-4 text-xs text-muted-foreground">
              This submission is not waiting for review.
              {submission.editor_note ? (
                <p className="mt-2 whitespace-pre-wrap text-foreground/80">Note: {submission.editor_note}</p>
              ) : null}
            </section>
          )}
        </aside>
      </div>
    </div>
  )
}
