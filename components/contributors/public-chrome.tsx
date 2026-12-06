import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"

/** Public chrome for /contributors, /contributors/join and the legal pages. */
export function PublicContributorChrome({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <main className="flex-1">{children}</main>
      <SiteFooter />
    </div>
  )
}
