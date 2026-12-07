import type { ReactNode } from "react"
import { redirect } from "next/navigation"
import { StudioShell } from "@/components/studio/studio-shell"
import { getContributor } from "@/lib/contributors/session"
import { TRUST_LEVEL_LABELS, type TrustLevel } from "@/lib/contributors/constants"
import { unreadNotificationCount } from "@/lib/studio/queries"

export const dynamic = "force-dynamic"

/**
 * The dashboard shell: fixed sidebar on desktop, app bar + bottom tabs on a
 * phone. Editor routes live in the sibling (editor) group so they get a
 * full-screen canvas instead of this chrome.
 */
export default async function DashboardLayout({ children }: { children: ReactNode }) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor")

  const unread = await unreadNotificationCount(contributor.id)
  const trust = (contributor.trust_level as TrustLevel) ?? 0

  return (
    <StudioShell
      contributor={{
        name: contributor.display_name,
        email: contributor.email,
        avatarUrl: contributor.avatar_url,
        trustLabel: TRUST_LEVEL_LABELS[trust],
        slug: contributor.slug,
      }}
      unread={unread}
    >
      {children}
    </StudioShell>
  )
}
