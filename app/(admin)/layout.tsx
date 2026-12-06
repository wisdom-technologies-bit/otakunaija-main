import type { ReactNode } from "react"
import { GlobalSiteChrome } from "@/components/global-site-chrome"

/**
 * Admin route group.
 *
 * Exists only so the admin area keeps the global chrome it had when it was
 * mounted at the root (announcement host, analytics, push init). The admin
 * pages themselves are unchanged: app/(admin)/admin/layout.tsx still renders
 * AdminShell and its own session guard.
 */
export default function AdminGroupLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <GlobalSiteChrome />
    </>
  )
}
