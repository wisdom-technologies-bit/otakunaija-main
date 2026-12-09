import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { getContributor } from "@/lib/contributors/session"
import { getSubmissionForContributor } from "@/lib/contributors/repo"
import { BLOG_CATEGORIES } from "@/lib/post-meta"
import { markdownToDoc } from "@/lib/studio/serialize-markdown"
import { normalizeStoredDoc } from "@/lib/studio/normalize"
import type { StudioDoc } from "@/lib/studio/schema"
import { ContributorEditor } from "@/components/studio/editor/contributor-editor"
import { listTagSuggestions } from "@/lib/studio/queries"
import { ClassicContributorEditor } from "@/components/studio/editor/classic-contributor-editor"

export const metadata: Metadata = {
  title: "Edit article",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function EditArticlePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ classic?: string }>
}) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor")

  const { id } = await params
  const { classic } = await searchParams
  const submissionId = Number(id)
  if (!Number.isInteger(submissionId) || submissionId <= 0) notFound()

  const submission = await getSubmissionForContributor(submissionId, contributor.id)
  if (!submission) notFound()

  const readOnly = submission.status !== "draft" && submission.status !== "changes_requested"

  const meta = {
    title: submission.title ?? "",
    excerpt: submission.excerpt ?? "",
    category: submission.category ?? "",
    tags: submission.tags ?? [],
    coverImage: submission.cover_image ?? "",
    coverAlt: "",
    coverCredit: submission.cover_credit ?? "",
    sources: (submission.sources as { url: string; label: string }[] | null) ?? [],
    readTime: submission.read_time_override ?? null,
  }

  // The classic editor is kept for one release: `?classic=1`.
  if (classic === "1") {
    return (
      <ClassicContributorEditor
        id={submission.id}
        readOnly={readOnly}
        status={submission.status}
        contentMd={submission.content_md ?? ""}
        meta={meta}
        categories={[...BLOG_CATEGORIES]}
      />
    )
  }

  // Canonical JSON when it exists; otherwise the old markdown is converted once
  // and the JSON becomes canonical from the next save onwards.
  // Normalised on read: a draft written before link `title` was allowed still
  // opens and still submits, without the writer touching it.
  const doc: StudioDoc | null = submission.content_json
    ? (normalizeStoredDoc(submission.content_json) as StudioDoc)
    : submission.content_md
      ? (normalizeStoredDoc(markdownToDoc(submission.content_md)) as StudioDoc)
      : null

  const tagSuggestions = await listTagSuggestions()

  return (
    <ContributorEditor
      id={submission.id}
      doc={doc}
      meta={meta}
      tagSuggestions={tagSuggestions}
      categories={[...BLOG_CATEGORIES]}
      readOnly={readOnly}
      contributorId={contributor.id}
      version={submission.version}
    />
  )
}
