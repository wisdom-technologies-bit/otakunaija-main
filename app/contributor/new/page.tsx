import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { PenLine } from "lucide-react"
import { ContributorChrome } from "@/components/contributors/contributor-chrome"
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

export default async function NewSubmissionPage() {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join")

  const counts = await getSubmissionCounts(contributor.id)
  const verdict = checkSubmissionLimits((contributor.trust_level as TrustLevel) ?? 0, counts)

  return (
    <ContributorChrome contributor={contributor} active="/contributor/new">
      <div className="mx-auto max-w-xl">
        <h1 className="font-display text-2xl font-bold md:text-3xl">New article</h1>
        <p className="mt-2 text-sm leading-relaxed text-foreground/75">
          You will get an editor with a checklist, autosave and a preview that looks exactly like the published page.
          Nothing goes live until an editor approves it.
        </p>

        {verdict.allowed ? (
          <form action={createDraftAction} className="mt-6">
            <button
              type="submit"
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-5 py-3 text-sm font-semibold text-primary-foreground hover:bg-primary/90"
            >
              <PenLine className="h-4 w-4" /> Start a draft
            </button>
          </form>
        ) : (
          <p className="mt-6 rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm text-orange-700 dark:text-orange-300">
            {verdict.message}
          </p>
        )}

        <ul className="mt-8 space-y-2 text-xs leading-relaxed text-muted-foreground">
          <li>News needs at least one source link.</li>
          <li>Every cover image needs a credit line.</li>
          <li>Images must be uploaded here, not pasted from another site.</li>
          <li>Earnings depend on real ad revenue and are not guaranteed.</li>
        </ul>
      </div>
    </ContributorChrome>
  )
}
