import type { Metadata } from "next"
import Link from "next/link"
import { redirect } from "next/navigation"
import { ArrowLeft, PenLine } from "lucide-react"
import { getContributor } from "@/lib/contributors/session"
import { createDraftAction } from "@/app/actions/submissions"
import { getSubmissionCounts } from "@/lib/contributors/repo"
import { checkSubmissionLimits } from "@/lib/contributors/limits"
import type { TrustLevel } from "@/lib/contributors/constants"

export const metadata: Metadata = {
  title: "New article",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function NewArticlePage() {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor%2Fnew")

  const counts = await getSubmissionCounts(contributor.id)
  const verdict = checkSubmissionLimits((contributor.trust_level as TrustLevel) ?? 0, counts)

  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col justify-center px-4 py-10">
      <Link href="/contributor" className="studio-tap inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-4 w-4" aria-hidden="true" /> Back to your dashboard
      </Link>
      <h1 className="mt-6 font-display text-2xl font-bold">New article</h1>
      <p className="mt-2 text-sm leading-relaxed text-foreground/75">
        You get the studio editor: an outline, a preview that matches the published page, autosave on this device and a
        checklist that runs before you submit. Nothing goes live until an editor approves it.
      </p>

      {verdict.allowed ? (
        <form action={createDraftAction} className="mt-6">
          <button
            type="submit"
            className="studio-tap inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
          >
            <PenLine className="h-4 w-4" aria-hidden="true" /> Start a draft
          </button>
        </form>
      ) : (
        <p className="mt-6 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm text-orange-700 dark:text-orange-300">
          {verdict.message}
        </p>
      )}
    </div>
  )
}
