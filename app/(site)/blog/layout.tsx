import type { ReactNode } from "react"
import { EnableNotifications } from "@/components/push/enable-notifications"
import { AaaMobileBanner } from "@/components/ads/aaa-mobile-banner"

export default function BlogLayout({ children }: { children: ReactNode }) {
  return (
    <>
      <AaaMobileBanner />
      {children}
      <EnableNotifications />
    </>
  )
}

