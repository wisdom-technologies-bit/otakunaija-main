import type { ReactNode } from "react"
import { redirect } from "next/navigation"
import { getContributor } from "@/lib/contributors/session"

export const dynamic = "force-dynamic"

/**
 * Full-screen editor frame.
 *
 * Deliberately has no dashboard sidebar and no public chrome: the writing
 * canvas is the whole screen. The top bar and panes are rendered by the studio
 * editor itself (components/studio/editor/*), which needs the session-scoped
 * draft, so this layout only guards.
 */
export default async function EditorLayout({ children }: { children: ReactNode }) {
  const contributor = await getContributor()
  if (!contributor) redirect("/contributors/join?next=%2Fcontributor")
  return <div className="min-h-dvh">{children}</div>
}
