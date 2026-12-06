import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { ProfileForm } from "@/components/contributors/profile-form"
import { getContributor } from "@/lib/contributors/session"
import { hasPublishedPost } from "@/lib/contributors/repo"

export const metadata: Metadata = {
  title: "Profile",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function ContributorProfilePage() {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor%2Fprofile")
  const slugLocked = await hasPublishedPost(contributor.id)

  return (
    <div>
      <header>
        <h1 className="font-display text-2xl font-bold tracking-tight">Profile</h1>
        <p className="mt-1 text-sm text-muted-foreground">This is what readers see on your author page.</p>
      </header>
      <div className="mt-6 max-w-2xl">
        <ProfileForm contributor={contributor} slugLocked={slugLocked} />
      </div>
    </div>
  )
}
