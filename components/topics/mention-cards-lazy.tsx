"use client"

/**
 * Loads the hover-card island only when it is worth loading.
 *
 * Two conditions, whichever comes first: the browser is idle, or the reader
 * points at / focuses a mention. Until then the article has no card code at all.
 * The island itself is a dynamic import, so it is its own chunk.
 */

import { useEffect, useState } from "react"

type Island = React.ComponentType

export default function MentionCardsLazy() {
  const [Island, setIsland] = useState<Island | null>(null)

  useEffect(() => {
    let cancelled = false

    const load = () => {
      if (cancelled) return
      void import("./mention-cards").then((module) => {
        if (!cancelled) setIsland(() => module.default as Island)
      })
    }

    const trigger = (event: Event) => {
      const target = event.target as HTMLElement | null
      if (target?.closest("a.entity-mention")) load()
    }

    document.addEventListener("mouseover", trigger)
    document.addEventListener("focusin", trigger)

    const requestIdle =
      typeof window.requestIdleCallback === "function"
        ? window.requestIdleCallback.bind(window)
        : (callback: IdleRequestCallback) => window.setTimeout(() => callback({ didTimeout: false, timeRemaining: () => 0 }), 1200)
    const handle = requestIdle(load)

    return () => {
      cancelled = true
      document.removeEventListener("mouseover", trigger)
      document.removeEventListener("focusin", trigger)
      if (typeof window.cancelIdleCallback === "function") window.cancelIdleCallback(handle)
      else window.clearTimeout(handle)
    }
  }, [])

  return Island ? <Island /> : null
}
