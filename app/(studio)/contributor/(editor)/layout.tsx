import type { ReactNode } from "react"
import { redirect } from "next/navigation"
import { StudioShell } from "@/components/studio/studio-shell"
import { getContributor } from "@/lib/contributors/session"
import { TRUST_LEVEL_LABELS, type TrustLevel } from "@/lib/contributors/constants"
import { unreadNotificationCount } from "@/lib/studio/queries"

export const dynamic = "force-dynamic"

/**
 * The editor routes now live INSIDE the dashboard shell: the desktop sidebar and
 * the mobile tab bar are the same as the dashboard's, so writing does not feel
 * like leaving the studio.
 *
 * The shell runs in editor mode, which hides its own app bar (the editor renders
 * the writing top bar) and lets the editor's focus-mode toggle collapse the
 * sidebar to icons and hide the mobile tabs while the keyboard is open.
 *
 * URLs are unchanged: /contributor/new and /contributor/articles/[id]/edit.
 */
export default async function EditorLayout({ children }: { children: ReactNode }) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor")

  const unread = await unreadNotificationCount(contributor.id)
  const trust = (contributor.trust_level as TrustLevel) ?? 0

  return (
    <StudioShell
      editorMode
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
