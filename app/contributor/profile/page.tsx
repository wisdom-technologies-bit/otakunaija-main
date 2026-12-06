import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { ContributorChrome } from "@/components/contributors/contributor-chrome"
import { ProfileForm } from "@/components/contributors/profile-form"
import { getContributor } from "@/lib/contributors/session"
import { hasPublishedPost } from "@/lib/contributors/repo"

export const metadata: Metadata = {
  title: "Your profile",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function ContributorProfilePage() {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join")
  const slugLocked = await hasPublishedPost(contributor.id)

  return (
    <ContributorChrome contributor={contributor} active="/contributor/profile">
      <h1 className="font-display text-2xl font-bold md:text-3xl">Profile</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        This is what readers see on your author page.
      </p>
      <div className="mt-8">
        <ProfileForm contributor={contributor} slugLocked={slugLocked} />
      </div>
    </ContributorChrome>
  )
}
