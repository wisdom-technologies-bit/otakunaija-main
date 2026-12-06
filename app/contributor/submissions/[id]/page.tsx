import type { Metadata } from "next"
import Link from "next/link"
import { notFound, redirect } from "next/navigation"
import { ContributorChrome } from "@/components/contributors/contributor-chrome"
import { SubmissionEditor } from "@/components/contributors/editor"
import { getContributor } from "@/lib/contributors/session"
import { getSubmissionForContributor } from "@/lib/contributors/repo"
import { BLOG_CATEGORIES } from "@/lib/posts"
import { allowedImageHosts } from "@/lib/contributors/images"
import { newsletterConfig } from "@/lib/newsletter/config"

export const metadata: Metadata = {
  title: "Your submission",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function SubmissionPage({ params }: { params: Promise<{ id: string }> }) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join")

  const { id } = await params
  const submissionId = Number(id)
  if (!Number.isInteger(submissionId) || submissionId <= 0) notFound()

  // Scoped by the session's contributor id: another contributor's id is a 404,
  // not a 403, so the route cannot be used to discover ids.
  const submission = await getSubmissionForContributor(submissionId, contributor.id)
  if (!submission) notFound()

  const readOnly = submission.status !== "draft" && submission.status !== "changes_requested"
  let host = "otakunaija.name.ng"
  try {
    host = new URL(newsletterConfig().siteUrl).hostname
  } catch {
    // keep the default
  }

  return (
    <ContributorChrome contributor={contributor} active="/contributor">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-primary">
            {submission.post_id ? "Edit of a published article" : "Submission"}
          </p>
          <h1 className="mt-1 font-display text-2xl font-bold md:text-3xl">
            {submission.title || "Untitled draft"}
          </h1>
        </div>
        <Link href="/contributor" className="text-xs font-medium text-primary underline underline-offset-2">
          Back to dashboard
        </Link>
      </div>

      {submission.status === "changes_requested" && submission.editor_note ? (
        <div className="mt-4 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm">
          <p className="font-semibold text-orange-700 dark:text-orange-300">An editor asked for changes</p>
          <p className="mt-1 whitespace-pre-wrap text-foreground/85">{submission.editor_note}</p>
        </div>
      ) : null}

      {submission.status === "rejected" && submission.editor_note ? (
        <div className="mt-4 rounded-lg border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm">
          <p className="font-semibold text-destructive">Not accepted</p>
          <p className="mt-1 whitespace-pre-wrap text-foreground/85">{submission.editor_note}</p>
        </div>
      ) : null}

      {submission.status === "submitted" ? (
        <p className="mt-4 rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground/75">
          This submission is with the editors and is read-only until they respond. You can withdraw it below.
        </p>
      ) : null}

      <div className="mt-6">
        <SubmissionEditor
          submission={submission}
          categories={BLOG_CATEGORIES}
          imageHosts={allowedImageHosts()}
          siteHost={host}
          readOnly={readOnly}
        />
      </div>
    </ContributorChrome>
  )
}
