import type { Metadata } from "next"
import { redirect } from "next/navigation"
import { getContributor } from "@/lib/contributors/session"

export const metadata: Metadata = {
  title: "Contributor studio",
  robots: { index: false, follow: false, nocache: true },
}

export const dynamic = "force-dynamic"

/**
 * Session guard for the whole studio.
 *
 * `getContributor()` verifies the contributor cookie signature AND re-reads the
 * contributor row, so a suspended or banned account is blocked on the next
 * request and an admin cookie can never satisfy it (different cookie, different
 * secret, different payload — see lib/contributors/auth.ts).
 */
export default async function ContributorStudioLayout({ children }: { children: React.ReactNode }) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor")
  return <>{children}</>
}
