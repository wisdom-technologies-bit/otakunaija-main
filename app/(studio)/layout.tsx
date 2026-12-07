import type { Metadata } from "next"
import type { ReactNode } from "react"
import "./studio.css"

/**
 * The contributor studio route group: a signed-in APP, not a section of the
 * website.
 *
 * Nothing from the public site is mounted here on purpose: no SiteHeader or
 * SiteFooter, no search, no announcement bell or cover, no newsletter prompt,
 * no push prompt, no ad slot, no cookie banner. Only the document from the root
 * layout (fonts, theme, toast host) is inherited.
 *
 * Every page under this group is noindex and session-guarded by
 * app/(studio)/contributor/layout.tsx (dashboard) or the studio editor layout.
 */
export const metadata: Metadata = {
  title: { default: "OtakuNaija Studio", template: "%s | OtakuNaija Studio" },
  robots: { index: false, follow: false, nocache: true },
}

export const dynamic = "force-dynamic"

/**
 * Applies the studio theme before first paint (no flash, no layout shift).
 * Mirrors the choice StudioThemeToggle persists; scoped to data-studio-theme,
 * which only .studio-root reads.
 */
const THEME_BOOTSTRAP = `(function(){try{var m=localStorage.getItem('otakunaija:studio:theme')||'dark';var r=m==='system'?(window.matchMedia('(prefers-color-scheme: light)').matches?'light':'dark'):m;var d=document.documentElement;d.dataset.studioTheme=r;d.dataset.studioThemeMode=m;}catch(e){}})()`

export default function StudioGroupLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <script dangerouslySetInnerHTML={{ __html: THEME_BOOTSTRAP }} />
      <div className="studio-root min-h-dvh bg-background text-foreground">{children}</div>
    </>
  )
}
