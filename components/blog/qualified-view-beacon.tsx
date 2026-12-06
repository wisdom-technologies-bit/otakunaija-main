"use client"

import { useEffect, useRef } from "react"

/**
 * Qualified-view beacon.
 *
 * Sends exactly ONE request per page view, and only when the article was really
 * being read: the tab has been visible for at least 10 seconds AND the visitor
 * has scrolled, tapped or typed at least once.
 *
 * Deliberately tiny: no dependencies, no cookies read or written, no listener
 * that survives after the send. The server hashes and stores nothing that
 * identifies the person (see app/api/views/route.ts).
 */

const MIN_VISIBLE_MS = 10_000
const TICK_MS = 1000

export function QualifiedViewBeacon({ postId }: { postId: number }) {
  const sentRef = useRef(false)

  useEffect(() => {
    if (sentRef.current) return

    let visibleMs = 0
    let interacted = false
    let lastTick = document.visibilityState === "visible" ? performance.now() : 0
    let timer: number | undefined

    const send = (dwellMs: number) => {
      if (sentRef.current) return
      sentRef.current = true
      if (timer) window.clearInterval(timer)
      cleanup()

      const payload = JSON.stringify({ postId, dwellMs: Math.round(dwellMs), interacted: true })
      // Post id in the body: `/api/posts/…` is the comment routes' `[slug]`
      // segment, and a second dynamic name there breaks Next's router.
      const url = "/api/views"
      try {
        if (navigator.sendBeacon) {
          const blob = new Blob([payload], { type: "application/json" })
          if (navigator.sendBeacon(url, blob)) return
        }
      } catch {
        // fall through to fetch
      }
      void fetch(url, {
        method: "POST",
        body: payload,
        headers: { "content-type": "application/json" },
        keepalive: true,
        credentials: "same-origin",
      }).catch(() => {})
    }

    const onInteraction = () => {
      interacted = true
    }
    const onVisibility = () => {
      const now = performance.now()
      if (document.visibilityState === "visible") {
        lastTick = now
      } else {
        visibleMs += now - lastTick
        lastTick = 0
      }
    }
    const tick = () => {
      const now = performance.now()
      if (document.visibilityState === "visible" && lastTick > 0) {
        visibleMs += now - lastTick
        lastTick = now
      }
      if (interacted && visibleMs >= MIN_VISIBLE_MS) send(visibleMs)
    }

    const cleanup = () => {
      document.removeEventListener("visibilitychange", onVisibility)
      window.removeEventListener("scroll", onInteraction, true)
      window.removeEventListener("pointerdown", onInteraction, true)
      window.removeEventListener("keydown", onInteraction, true)
      window.removeEventListener("touchstart", onInteraction, true)
    }

    document.addEventListener("visibilitychange", onVisibility)
    window.addEventListener("scroll", onInteraction, { passive: true, capture: true })
    window.addEventListener("pointerdown", onInteraction, { passive: true, capture: true })
    window.addEventListener("keydown", onInteraction, true)
    window.addEventListener("touchstart", onInteraction, { passive: true, capture: true })

    timer = window.setInterval(tick, TICK_MS)

    return cleanup
  }, [postId])

  return null
}
