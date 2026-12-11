"use client"

import { useEffect, useRef, useState } from "react"

/**
 * Reading progress for the top of the article.
 *
 * Prompt 54 Part 2.5. Three things changed from the first version:
 *
 *   1. It measures the ARTICLE, not the document. The old version divided
 *      window.scrollY by the whole page height, so the related-articles grid and
 *      the footer counted as reading. On a long page with a big comments block
 *      the bar could sit at 60% when the article was finished.
 *   2. It shows "x min left" from the words actually below the fold, and stops
 *      claiming time left once the article is behind you.
 *   3. It is a real progressbar for assistive tech (aria-valuenow, updated
 *      rarely) while staying aria-live="off" so a screen reader is not
 *      interrupted on every pixel.
 *
 * One passive scroll listener, rAF-throttled, no dependencies.
 */
export function ReadingProgress({ wordsPerMinute = 220 }: { wordsPerMinute?: number }) {
  const [progress, setProgress] = useState(0)
  const [minutesLeft, setMinutesLeft] = useState<number | null>(null)
  const articleWords = useRef(0)

  useEffect(() => {
    const article = document.querySelector<HTMLElement>("[data-studio-article]")
    if (article) {
      articleWords.current = (article.textContent ?? "").trim().split(/\s+/).filter(Boolean).length
    }

    let frame = 0
    const update = () => {
      frame = 0
      const target = document.querySelector<HTMLElement>("[data-studio-article]")
      if (!target) return
      const rect = target.getBoundingClientRect()
      const start = rect.top + window.scrollY
      // Where the reader's eye is: the middle of the viewport, not the top,
      // because the top of the screen is already past the paragraph it shows.
      const eye = window.scrollY + window.innerHeight * 0.5
      const height = rect.height
      const ratio = height > 0 ? Math.min(1, Math.max(0, (eye - start) / height)) : 0
      setProgress(ratio)

      if (articleWords.current > 0) {
        const wordsLeft = Math.round(articleWords.current * (1 - ratio))
        setMinutesLeft(ratio >= 0.995 ? 0 : Math.max(1, Math.round(wordsLeft / wordsPerMinute)))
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

  const percent = Math.round(progress * 100)

  return (
    <div className="sticky top-0 z-30 -mx-4 mb-2 md:-mx-6 print:hidden">
      <div
        className="h-0.5 w-full bg-border"
        role="progressbar"
        aria-label="Article reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        aria-live="off"
      >
        <div className="h-full bg-primary transition-[width] duration-150" style={{ width: `${progress * 100}%` }} />
      </div>
      <p className="px-4 pt-1 text-right text-[11px] text-muted-foreground md:px-6" aria-live="off">
        {minutesLeft === null ? null : minutesLeft === 0 ? "End of article" : `${minutesLeft} min left`}
      </p>
    </div>
  )
}
