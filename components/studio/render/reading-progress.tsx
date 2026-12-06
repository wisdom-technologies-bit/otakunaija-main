"use client"

import { useEffect, useState } from "react"

/**
 * Reading progress bar and "x min left". Passive listener, rAF-throttled, no
 * dependencies. Only mounted on JSON articles.
 */
export function ReadingProgress({ wordsPerMinute = 220 }: { wordsPerMinute?: number }) {
  const [progress, setProgress] = useState(0)
  const [minutesLeft, setMinutesLeft] = useState<number | null>(null)

  useEffect(() => {
    let frame = 0
    const update = () => {
      frame = 0
      const doc = document.documentElement
      const total = doc.scrollHeight - window.innerHeight
      const ratio = total > 0 ? Math.min(1, Math.max(0, window.scrollY / total)) : 0
      setProgress(ratio)
      const article = document.querySelector<HTMLElement>("[data-studio-article]")
      if (article) {
        const words = (article.textContent ?? "").trim().split(/\s+/).filter(Boolean).length
        const left = Math.max(0, Math.round((words * (1 - ratio)) / wordsPerMinute))
        setMinutesLeft(left)
      }
    }
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(update)
    }
    update()
    window.addEventListener("scroll", onScroll, { passive: true })
    window.addEventListener("resize", onScroll, { passive: true })
    return () => {
      window.removeEventListener("scroll", onScroll)
      window.removeEventListener("resize", onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [wordsPerMinute])

  return (
    <div className="sticky top-0 z-30 -mx-4 mb-2 md:-mx-6">
      <div className="h-0.5 w-full bg-border" role="presentation">
        <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="px-4 pt-1 text-right text-[11px] text-muted-foreground md:px-6" aria-live="off">
        {minutesLeft === null ? null : minutesLeft === 0 ? "Last lines" : `${minutesLeft} min left`}
      </p>
    </div>
  )
}
