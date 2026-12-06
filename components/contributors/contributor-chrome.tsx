import Link from "next/link"
import { SiteHeader } from "@/components/site-header"
import { SiteFooter } from "@/components/site-footer"
import { cn } from "@/lib/utils"
import type { ContributorRow } from "@/lib/contributors/repo"
import { signOutAction } from "@/app/actions/contributors"

const NAV = [
  { href: "/contributor", label: "Dashboard" },
  { href: "/contributor/new", label: "New article" },
  { href: "/contributor/profile", label: "Profile" },
]

/**
 * Chrome for the signed-in contributor area. Deliberately plain: most
 * contributors are on a phone with a weak connection, so this is text and
 * links, no client-side JavaScript beyond the site header.
 */
export function ContributorChrome({
  contributor,
  active,
  children,
}: {
  contributor: ContributorRow
  active?: string
  children: React.ReactNode
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <SiteHeader />
      <div className="border-b border-border bg-card/40">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 md:px-6">
          <span className="text-xs font-semibold uppercase tracking-wider text-primary">Contributor</span>
          <nav className="flex flex-1 flex-wrap items-center gap-1">
            {NAV.map((item) => (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "rounded-md px-2.5 py-1.5 text-sm font-medium",
                  active === item.href
                    ? "bg-primary/10 text-primary"
                    : "text-foreground/70 hover:bg-card hover:text-foreground",
                )}
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="flex items-center gap-3">
            <span className="hidden max-w-[12rem] truncate text-xs text-muted-foreground sm:block">
              {contributor.display_name}
            </span>
            <form action={signOutAction}>
              <button
                type="submit"
                className="rounded-md border border-border px-2.5 py-1.5 text-xs font-medium text-foreground/80 hover:bg-card"
              >
                Sign out
              </button>
            </form>
          </div>
        </div>
      </div>
      <main className="flex-1">
        <div className="mx-auto max-w-5xl px-4 py-6 md:px-6 md:py-10">{children}</div>
      </main>
      <SiteFooter />
    </div>
  )
}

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
