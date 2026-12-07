import type { ReactNode } from "react"
import { GlobalSiteChrome } from "@/components/global-site-chrome"

/**
 * Public site route group.
 *
 * Every public page lives here so the shared marketing chrome (announcements,
 * ads, push prompts, analytics) is mounted once and never leaks into the
 * contributor studio. Route groups do not appear in the URL: this group's pages
 * keep the exact paths they had at app/.
 */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return (
    <>
      {children}
      <GlobalSiteChrome />
    </>
  )
}
