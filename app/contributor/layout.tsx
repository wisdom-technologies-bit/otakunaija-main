import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { requireContributor } from "@/lib/contributors/session"

export const metadata: Metadata = {
  title: "Contributor dashboard",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

export default async function ContributorLayout({ children }: { children: React.ReactNode }) {
  const contributor = await requireContributor()
  if (!contributor) redirect("/contributors/join")
  // The chrome is rendered by each page so it can highlight the active tab; the
  // guard lives here so no page under /contributor can forget it.
  return <>{children}</>
}
