"use client"

import Link from "next/link"
import { useEffect, useState } from "react"
import { AAA_PAGE_PATH } from "@/lib/partners/anime-art-academy"

/**
 * Slide-out partner banner for phones.
 *
 * Appears under the sticky site header on the home page, the blog index and
 * blog articles only, once the reader is about a third of the way down the
 * page. It is a 320x50 crop of the Anime Art Academy banner pack, so it never
 * pushes layout around, and it can be dismissed for the rest of the session.
 *
 * Kept out of the shared chrome on purpose: the episodes pages and the
 * contributor studio should not carry it.
 */

const DISMISS_KEY = "aaa-banner-dismissed"
const SHOW_AT = 0.35

export function AaaMobileBanner() {
  const [open, setOpen] = useState(false)
  const [dismissed, setDismissed] = useState(false)

  useEffect(() => {
    if (typeof window === "undefined") return
    if (window.sessionStorage.getItem(DISMISS_KEY) === "1") {
      setDismissed(true)
      return
    }
    // Phones only. On a wide screen this component stays inert.
    if (!window.matchMedia("(max-width: 767px)").matches) return

    const onScroll = () => {
      const doc = document.documentElement
      const travel = doc.scrollHeight - doc.clientHeight
      if (travel <= 0) return
      if (doc.scrollTop / travel >= SHOW_AT) {
        setOpen(true)
        window.removeEventListener("scroll", onScroll)
      }
    }

    window.addEventListener("scroll", onScroll, { passive: true })
    onScroll()
    return () => window.removeEventListener("scroll", onScroll)
  }, [])

  const close = () => {
    setOpen(false)
    setDismissed(true)
    try {
      window.sessionStorage.setItem(DISMISS_KEY, "1")
    } catch {
      /* private mode: the banner simply returns next session */
    }
  }

  if (dismissed) return null

  return (
    <div
      data-testid="aaa-mobile-banner"
      aria-hidden={!open}
      className={`fixed inset-x-0 top-[4.375rem] z-30 md:hidden ${
        open ? "pointer-events-auto" : "pointer-events-none"
      }`}
      style={{
        transform: open ? "translateY(0)" : "translateY(-130%)",
        transition: "transform 420ms cubic-bezier(0.22, 0.61, 0.36, 1)",
      }}
    >
      <div className="mx-auto flex max-w-[420px] items-center justify-center gap-1 border-x border-b border-black/15 bg-[#faf8f5] px-2 py-1.5 shadow-[0_14px_24px_-18px_rgba(0,0,0,0.8)]">
        <Link
          href={AAA_PAGE_PATH}
          aria-label="Learn how to draw anime with Anime Art Academy"
          className="block shrink-0"
          onClick={() => setOpen(false)}
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/partners/anime-art-academy/mobile-320x50-pink.webp"
            alt="Anime Art Academy"
            width={320}
            height={50}
            loading="lazy"
            decoding="async"
            className="block h-[50px] w-[320px] max-w-[calc(100vw-64px)] object-contain"
          />
        </Link>
        <button
          type="button"
          onClick={close}
          aria-label="Dismiss banner"
          className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#141416]/60 transition-colors hover:bg-black/5 hover:text-[#141416]"
        >
          <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.5" aria-hidden="true">
            <path d="M6 6l12 12M18 6L6 18" strokeLinecap="round" />
          </svg>
        </button>
      </div>
    </div>
  )
}
