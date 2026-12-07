import Script from "next/script"
import { Analytics } from "@vercel/analytics/next"
import { SpeedInsights } from "@vercel/speed-insights/next"
import { OneSignalInit } from "@/components/push/onesignal-init"
import { ScrollToTop } from "@/components/ScrollToTop"
import { AnnouncementHost } from "@/components/announcements/announcement-host"

/**
 * The site's global, non-structural chrome: announcement cover/bell, push
 * prompts, scroll restoration, analytics and the Monetag ad tag.
 *
 * Mounted by app/(site)/layout.tsx for every public page and by
 * app/(admin)/layout.tsx so the admin area keeps exactly what it had before the
 * route-group split. It is deliberately NOT mounted for app/(studio), where the
 * contributor works: no ads, no announcement cover, no push prompt.
 */
export function GlobalSiteChrome() {
  return (
    <>
      {/* Marker for tests: the studio must never render this subtree. */}
      <div data-global-chrome hidden />
      <ScrollToTop />
      <AnnouncementHost />
      <Script id="monetag-tag" strategy="afterInteractive">
        {`(function(s){s.dataset.zone='11348618',s.src='https://al5sm.com/tag.min.js'})([document.documentElement, document.body].filter(Boolean).pop().appendChild(document.createElement('script')))`}
      </Script>
      {process.env.NODE_ENV === "production" && <Analytics />}
      {process.env.NODE_ENV === "production" && <SpeedInsights />}
      <Script src="https://scripts.simpleanalyticscdn.com/latest.js" />
      <OneSignalInit />
    </>
  )
}
