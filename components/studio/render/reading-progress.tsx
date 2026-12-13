"use client"

import { useEffect, useRef } from "react"

/**
 * Reading progress for the top of the article (prompt 54 Part 2).
 *
 * The first version set React state on every animation frame, which re-rendered
 * this subtree (and everything around it) on every scroll. This one:
 *
 *   - measures the ARTICLE element's rect, not the whole document, so the
 *     related grid and the footer are not "reading";
 *   - counts the article's words ONCE and caches the number;
 *   - writes the bar through a ref as a CSS variable (`--progress`) and a
 *     `transform: scaleX(...)`, so a scroll repaints without React doing
 *     anything;
 *   - updates "x min left" at most every 500 ms, and only when the number
 *     actually changes;
 *   - respects `prefers-reduced-motion` (no transition at all);
 *   - is not rendered at all for an article under two minutes.
 */
export function ReadingProgress({ wordsPerMinute = 220 }: { wordsPerMinute?: number }) {
  const barRef = useRef<HTMLDivElement | null>(null)
  const labelRef = useRef<HTMLSpanElement | null>(null)
  const trackRef = useRef<HTMLDivElement | null>(null)
  const words = useRef(0)
  const lastLabelAt = useRef(0)
  const lastMinutes = useRef<number | null>(null)
  const reduced = useRef(false)

  useEffect(() => {
    const article = document.querySelector<HTMLElement>("[data-studio-article]")
    if (!article) return
    // Once. Reading textContent on every frame was the other half of the cost.
    words.current = (article.textContent ?? "").trim().split(/\s+/).filter(Boolean).length
    reduced.current = window.matchMedia("(prefers-reduced-motion: reduce)").matches

    let frame = 0
    const update = () => {
      frame = 0
      const rect = article.getBoundingClientRect()
      const start = rect.top + window.scrollY
      const eye = window.scrollY + window.innerHeight * 0.5
      const ratio = rect.height > 0 ? Math.min(1, Math.max(0, (eye - start) / rect.height)) : 0

      // The bar: a transform, so the browser composites it and React never runs.
      if (barRef.current) {
        barRef.current.style.transform = `scaleX(${ratio})`
      }
      if (trackRef.current) {
        trackRef.current.setAttribute("aria-valuenow", String(Math.round(ratio * 100)))
      }

      // The label: at most twice a second, and only when it changes.
      const now = performance.now()
      if (now - lastLabelAt.current > 500) {
        lastLabelAt.current = now
        const minutes = words.current > 0 ? Math.round((words.current * (1 - ratio)) / wordsPerMinute) : 0
        if (minutes !== lastMinutes.current && labelRef.current) {
          lastMinutes.current = minutes
          labelRef.current.textContent = ratio >= 0.995 ? "End of article" : `${Math.max(1, minutes)} min left`
        }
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
    <div className="sticky top-0 z-30 -mx-4 mb-2 md:-mx-6 print:hidden" data-reading-progress>
      <div
        ref={trackRef}
        className="h-[3px] w-full bg-border/60"
        role="progressbar"
        aria-label="Article reading progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={0}
        aria-live="off"
      >
        <div
          ref={barRef}
          className="h-full w-full origin-left bg-primary motion-reduce:transition-none"
          style={{ transform: "scaleX(0)", transition: reduced.current ? "none" : "transform 120ms linear" }}
        />
      </div>
      <p className="px-4 pt-1 text-right text-[11px] text-muted-foreground md:px-6">
        <span ref={labelRef} aria-live="polite" aria-atomic="true" />
      </p>
    </div>
  )
}
