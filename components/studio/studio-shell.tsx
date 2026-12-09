"use client"

import Link from "next/link"
import { usePathname } from "next/navigation"
import { createContext, useContext, useEffect, useMemo, useState } from "react"
import {
  BarChart3,
  Bell,
  BookOpen,
  ChevronLeft,
  ExternalLink,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  Plus,
  Sparkles,
  User,
  Wallet,
} from "lucide-react"
import { STUDIO_SIDEBAR_STORAGE_KEY, STUDIO_EDITOR_FOCUS_STORAGE_KEY } from "@/lib/studio/constants"
import { cn } from "@/lib/utils"
import { signOutAction } from "@/app/actions/contributors"
import { StudioThemeToggle } from "./theme-toggle"

export type StudioContributor = {
  name: string
  email: string
  avatarUrl: string | null
  trustLabel: string
  slug: string
}

type NavItem = {
  href: string
  label: string
  icon: typeof LayoutDashboard
  exact?: boolean
  badge?: number
  disabled?: string
}

const PAGE_TITLES: { match: (path: string) => boolean; title: string }[] = [
  { match: (p) => p === "/contributor", title: "Overview" },
  { match: (p) => p.startsWith("/contributor/articles"), title: "Articles" },
  { match: (p) => p.startsWith("/contributor/analytics"), title: "Analytics" },
  { match: (p) => p.startsWith("/contributor/notifications"), title: "Notifications" },
  { match: (p) => p.startsWith("/contributor/profile"), title: "Profile" },
  { match: (p) => p.startsWith("/contributor/help"), title: "Guidelines and help" },
]

function titleFor(pathname: string): string {
  return PAGE_TITLES.find((entry) => entry.match(pathname))?.title ?? "Studio"
}

/** Bottom tab bar items on phones. The centre "+" is rendered separately. */
const MOBILE_LEFT: NavItem[] = [
  { href: "/contributor", label: "Overview", icon: LayoutDashboard, exact: true },
  { href: "/contributor/articles", label: "Articles", icon: FileText },
]
const MOBILE_RIGHT: NavItem[] = [
  { href: "/contributor/analytics", label: "Analytics", icon: BarChart3 },
  { href: "/contributor/profile", label: "Profile", icon: User },
]

type StudioChrome = {
  focusMode: boolean
  setFocusMode: (next: boolean) => void
  editorMode: boolean
}

const StudioChromeContext = createContext<StudioChrome | null>(null)

/**
 * Focus mode, exposed to the editor that lives inside this shell.
 *
 * The editor cannot reach the sidebar directly: it is rendered as this shell's
 * children. The context is how the editor's own toggle collapses the sidebar and
 * hides the mobile tab bar.
 */
export function useStudioChrome(): StudioChrome | null {
  return useContext(StudioChromeContext)
}

export function StudioShell({
  contributor,
  unread,
  children,
  editorMode = false,
}: {
  contributor: StudioContributor
  unread: number
  children: React.ReactNode
  /**
   * Editor routes: the shell keeps the sidebar and the mobile tab bar but not
   * its own app bar, because the editor renders the writing top bar itself.
   */
  editorMode?: boolean
}) {
  const pathname = usePathname() ?? "/contributor"
  const [collapsed, setCollapsed] = useState(false)
  const [moreOpen, setMoreOpen] = useState(false)
  const [focusMode, setFocusModeState] = useState(false)
  const [keyboardOpen, setKeyboardOpen] = useState(false)
  const title = titleFor(pathname)

  useEffect(() => {
    try {
      setCollapsed(window.localStorage.getItem(STUDIO_SIDEBAR_STORAGE_KEY) === "1")
      if (editorMode) setFocusModeState(window.localStorage.getItem(STUDIO_EDITOR_FOCUS_STORAGE_KEY) === "1")
    } catch {
      // ignore: private mode still works, the preference just does not persist
    }
  }, [editorMode])

  // On a phone the bottom tabs must get out of the way of the keyboard, or they
  // sit on top of the line the writer is typing into.
  useEffect(() => {
    const viewport = typeof window !== "undefined" ? window.visualViewport : null
    if (!viewport) return
    const update = () => {
      const hidden = window.innerHeight - viewport.height
      setKeyboardOpen(hidden > 140)
    }
    update()
    viewport.addEventListener("resize", update)
    viewport.addEventListener("scroll", update)
    return () => {
      viewport.removeEventListener("resize", update)
      viewport.removeEventListener("scroll", update)
    }
  }, [])

  const setFocusMode = (next: boolean) => {
    setFocusModeState(next)
    try {
      window.localStorage.setItem(STUDIO_EDITOR_FOCUS_STORAGE_KEY, next ? "1" : "0")
    } catch {
      // ignore
    }
  }

  const chrome = useMemo<StudioChrome>(
    () => ({ focusMode, setFocusMode, editorMode }),
    [editorMode, focusMode],
  )

  const sidebarCollapsed = collapsed || (editorMode && focusMode)

  function toggleCollapsed() {
    setCollapsed((previous) => {
      const next = !previous
      try {
        window.localStorage.setItem(STUDIO_SIDEBAR_STORAGE_KEY, next ? "1" : "0")
      } catch {
        // ignore
      }
      return next
    })
  }

  const nav: NavItem[] = [
    { href: "/contributor", label: "Overview", icon: LayoutDashboard, exact: true },
    { href: "/contributor/articles", label: "Articles", icon: FileText },
    { href: "/contributor/analytics", label: "Analytics", icon: BarChart3 },
    { href: "/contributor/notifications", label: "Notifications", icon: Bell, badge: unread },
    { href: "#earnings", label: "Earnings", icon: Wallet, disabled: "Opens in Phase 2" },
    { href: "/contributor/profile", label: "Profile", icon: User },
    { href: "/contributor/help", label: "Guidelines and help", icon: BookOpen },
  ]

  const isActive = (item: NavItem) =>
    item.exact ? pathname === item.href : pathname === item.href || pathname.startsWith(`${item.href}/`)

  return (
    <StudioChromeContext.Provider value={chrome}>
    <div className="studio-root flex min-h-dvh bg-background text-foreground">
      <a
        href="#studio-main"
        className="sr-only focus:not-sr-only focus:absolute focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-primary focus:px-3 focus:py-2 focus:text-sm focus:font-semibold focus:text-primary-foreground"
      >
        Skip to content
      </a>

      {/* ---------------------------------------------------------------- */}
      {/* Desktop sidebar                                                   */}
      {/* ---------------------------------------------------------------- */}
      <aside
        className={cn(
          "sticky top-0 hidden h-dvh shrink-0 flex-col border-r border-border bg-[var(--sidebar)] lg:flex",
          sidebarCollapsed ? "w-[var(--studio-sidebar-collapsed)]" : "w-[var(--studio-sidebar)]",
        )}
        aria-label="Studio navigation"
      >
        <div className="flex h-16 items-center gap-2 px-3">
          <Link
            href="/contributor"
            className="flex min-w-0 items-center gap-2 font-display text-lg font-bold tracking-tight"
            aria-label="OtakuNaija Studio home"
          >
            <span className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-primary/15 text-primary">
              <Sparkles className="h-4 w-4" aria-hidden="true" />
            </span>
            {!sidebarCollapsed && <span className="truncate">OtakuNaija</span>}
          </Link>
          <button
            type="button"
            onClick={toggleCollapsed}
            className="studio-tap ml-auto grid place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
            aria-expanded={!sidebarCollapsed}
            aria-label={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
            title={sidebarCollapsed ? "Expand sidebar" : "Collapse sidebar"}
          >
            <ChevronLeft className={cn("h-4 w-4 transition-transform", sidebarCollapsed && "rotate-180")} aria-hidden="true" />
          </button>
        </div>

        <nav className="flex-1 space-y-0.5 px-2 py-2">
          {nav.map((item) => {
            const Icon = item.icon
            if (item.disabled) {
              return (
                <div
                  key={item.label}
                  aria-disabled="true"
                  title={sidebarCollapsed ? `${item.label} — ${item.disabled}` : undefined}
                  className={cn(
                    "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm text-muted-foreground/60",
                    sidebarCollapsed && "justify-center px-0",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  {!sidebarCollapsed && (
                    <span className="flex min-w-0 flex-1 items-center justify-between gap-2">
                      <span className="truncate">{item.label}</span>
                      <span className="rounded-full border border-border px-1.5 py-0.5 text-[10px] uppercase tracking-wide">
                        Phase 2
                      </span>
                    </span>
                  )}
                </div>
              )
            }
            const active = isActive(item)
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                title={sidebarCollapsed ? item.label : undefined}
                className={cn(
                  "flex items-center gap-3 rounded-lg px-2.5 py-2 text-sm font-medium",
                  active
                    ? "bg-primary/12 text-primary"
                    : "text-foreground/75 hover:bg-muted hover:text-foreground",
                  sidebarCollapsed && "justify-center px-0",
                )}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                {!sidebarCollapsed && <span className="flex-1 truncate">{item.label}</span>}
                {!sidebarCollapsed && item.badge ? (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
                    {item.badge > 99 ? "99+" : item.badge}
                  </span>
                ) : null}
                {sidebarCollapsed && item.badge ? (
                  <span className="sr-only">{item.badge} unread</span>
                ) : null}
              </Link>
            )
          })}
        </nav>

        <div className="border-t border-border p-2">
          <div className={cn("flex items-center gap-2 rounded-lg p-1.5", sidebarCollapsed && "justify-center")}>
            <Avatar contributor={contributor} />
            {!sidebarCollapsed && (
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">{contributor.name}</p>
                <span className="inline-flex items-center rounded-full bg-primary/10 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wider text-primary">
                  {contributor.trustLabel}
                </span>
              </div>
            )}
          </div>
          <form action={signOutAction}>
            <button
              type="submit"
              className={cn(
                "mt-1 flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-sm text-foreground/70 hover:bg-muted hover:text-foreground",
                sidebarCollapsed && "justify-center px-0",
              )}
              title={sidebarCollapsed ? "Sign out" : undefined}
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              {!sidebarCollapsed && "Sign out"}
            </button>
          </form>
        </div>
      </aside>

      {/* ---------------------------------------------------------------- */}
      {/* Main column                                                       */}
      {/* ---------------------------------------------------------------- */}
      <div className="flex min-w-0 flex-1 flex-col">
        {editorMode ? null : (
        <header className="studio-safe-top sticky top-0 z-30 border-b border-border bg-background/85 backdrop-blur">
          <div className="flex h-14 items-center gap-2 px-3 lg:h-16 lg:px-6">
            <button
              type="button"
              onClick={() => setMoreOpen((open) => !open)}
              className="studio-tap grid place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground lg:hidden"
              aria-expanded={moreOpen}
              aria-controls="studio-more"
              aria-label="More"
            >
              <Menu className="h-5 w-5" aria-hidden="true" />
            </button>

            <p className="min-w-0 flex-1 truncate font-display text-base font-semibold lg:text-lg" aria-hidden="true">
              {title}
            </p>

            <Link
              href="/contributor/new"
              className="studio-tap hidden items-center gap-1.5 rounded-lg bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 sm:inline-flex"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              New article
            </Link>

            <Link
              href="/contributor/notifications"
              className="studio-tap relative grid place-items-center rounded-md text-foreground/75 hover:bg-muted hover:text-foreground"
              aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
            >
              <Bell className="h-5 w-5" aria-hidden="true" />
              {unread > 0 && (
                <span className="absolute right-1.5 top-1.5 grid h-4 min-w-4 place-items-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                  {unread > 9 ? "9+" : unread}
                </span>
              )}
            </Link>

            <StudioThemeToggle className="hidden sm:inline-flex" />

            <Link
              href={`/authors/${contributor.slug}`}
              className="studio-tap hidden items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground/75 hover:bg-muted hover:text-foreground md:inline-flex"
            >
              <User className="h-4 w-4" aria-hidden="true" />
              My author page
            </Link>

            <Link
              href="/"
              target="_blank"
              rel="noopener"
              className="studio-tap hidden items-center gap-1.5 rounded-md px-2 text-sm font-medium text-foreground/75 hover:bg-muted hover:text-foreground md:inline-flex"
            >
              <ExternalLink className="h-4 w-4" aria-hidden="true" />
              Open OtakuNaija
            </Link>
          </div>

          {moreOpen && (
            <div id="studio-more" className="border-t border-border bg-card px-3 py-2 lg:hidden">
              <nav aria-label="More studio pages" className="grid gap-1">
                {nav
                  .filter((item) => !MOBILE_LEFT.concat(MOBILE_RIGHT).some((tab) => tab.href === item.href))
                  .map((item) => {
                    const Icon = item.icon
                    if (item.disabled) {
                      return (
                        <span
                          key={item.label}
                          className="flex items-center gap-2 rounded-md px-2 py-2 text-sm text-muted-foreground/60"
                          aria-disabled="true"
                        >
                          <Icon className="h-4 w-4" aria-hidden="true" />
                          {item.label}
                          <span className="ml-auto rounded-full border border-border px-1.5 py-0.5 text-[10px] uppercase">
                            Phase 2
                          </span>
                        </span>
                      )
                    }
                    return (
                      <Link
                        key={item.href}
                        href={item.href}
                        onClick={() => setMoreOpen(false)}
                        className="flex items-center gap-2 rounded-md px-2 py-2 text-sm font-medium text-foreground/80 hover:bg-muted"
                      >
                        <Icon className="h-4 w-4" aria-hidden="true" />
                        {item.label}
                        {item.badge ? (
                          <span className="ml-auto rounded-full bg-primary px-1.5 py-0.5 text-[10px] font-bold text-primary-foreground">
                            {item.badge}
                          </span>
                        ) : null}
                      </Link>
                    )
                  })}
              </nav>
              <div className="mt-2 flex items-center justify-between gap-2 border-t border-border pt-2">
                <StudioThemeToggle />
                <Link href={`/authors/${contributor.slug}`} className="text-sm font-medium text-foreground/75">
                  My author page
                </Link>
                <Link href="/" target="_blank" rel="noopener" className="text-sm font-medium text-foreground/75">
                  Open site
                </Link>
              </div>
              <form action={signOutAction} className="mt-2">
                <button type="submit" className="studio-tap flex w-full items-center gap-2 rounded-md px-2 text-sm text-foreground/75">
                  <LogOut className="h-4 w-4" aria-hidden="true" /> Sign out
                </button>
              </form>
            </div>
          )}
        </header>
        )}

        <main
          id="studio-main"
          className={
            editorMode
              ? "min-w-0 flex-1"
              : "mx-auto w-full max-w-6xl flex-1 px-3 pb-28 pt-4 lg:px-6 lg:pb-10 lg:pt-6"
          }
        >
          {children}
        </main>
      </div>

      {/* ---------------------------------------------------------------- */}
      {/* Mobile bottom tab bar                                             */}
      {/* ---------------------------------------------------------------- */}
      <nav
        aria-label="Studio tabs"
        className={cn(
          "studio-safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 items-end border-t border-border bg-background/95 pb-1 backdrop-blur lg:hidden",
          (keyboardOpen || (editorMode && focusMode)) && "hidden",
        )}
      >
        {MOBILE_LEFT.map((item) => (
          <TabLink key={item.href} item={item} active={isActive(item)} />
        ))}
        <Link
          href="/contributor/new"
          aria-label="New article"
          className="mx-auto -mt-4 grid h-14 w-14 place-items-center rounded-full bg-primary text-primary-foreground shadow-lg shadow-primary/30"
        >
          <Plus className="h-6 w-6" aria-hidden="true" />
        </Link>
        {MOBILE_RIGHT.map((item) => (
          <TabLink key={item.href} item={item} active={isActive(item)} />
        ))}
      </nav>
    </div>
    </StudioChromeContext.Provider>
  )
}

function TabLink({ item, active }: { item: NavItem; active: boolean }) {
  const Icon = item.icon
  return (
    <Link
      href={item.href}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex min-h-[52px] flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-medium",
        active ? "text-primary" : "text-muted-foreground",
      )}
    >
      <Icon className="h-5 w-5" aria-hidden="true" />
      {item.label}
    </Link>
  )
}

function Avatar({ contributor }: { contributor: StudioContributor }) {
  if (contributor.avatarUrl) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={contributor.avatarUrl}
        alt=""
        width={32}
        height={32}
        className="h-8 w-8 shrink-0 rounded-full border border-border object-cover"
      />
    )
  }
  return (
    <span
      aria-hidden="true"
      className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-primary/15 text-xs font-bold uppercase text-primary"
    >
      {contributor.name.slice(0, 2)}
    </span>
  )
}
