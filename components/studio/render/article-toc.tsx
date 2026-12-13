"use client"

import { useCallback, useEffect, useRef, useState } from "react"

type Heading = { id: string; text: string; level: number }

/**
 * Table of contents for JSON articles.
 *
 * Prompt 54 Part 2.5. The rail was already here; what it did not do:
 *
 *   - follow the reader once a heading had been scrolled past and no heading
 *     was intersecting (the old observer only reacted to visible headings, so
 *     between two long sections the highlight stuck to the earlier one);
 *   - show which section you were in while the mobile block was collapsed;
 *   - let a writer link to a section, which is the single most common thing an
 *     editor does when sending a note ("see the third point").
 *
 * One IntersectionObserver for the general case plus one cheap scroll handler
 * that only runs while no heading is intersecting.
 */
export function ArticleToc({ headings }: { headings: Heading[] }) {
  const [active, setActive] = useState<string>(headings[0]?.id ?? "")
  const [copied, setCopied] = useState<string | null>(null)
  const visible = useRef<Set<string>>(new Set())

  useEffect(() => {
    if (headings.length === 0) return
    const elements = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => Boolean(element))
    if (elements.length === 0) return

    visible.current = new Set()

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.current.add(entry.target.id)
          else visible.current.delete(entry.target.id)
        }
        const first = headings.find((heading) => visible.current.has(heading.id))
        if (first) setActive(first.id)
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: [0, 1] },
    )
    elements.forEach((element) => observer.observe(element))

    // Between two headings nothing is intersecting. Pick the last heading whose
    // top has passed the top of the viewport, which is the section being read.
    let frame = 0
    const onScroll = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        if (visible.current.size > 0) return
        let current = headings[0]?.id ?? ""
        for (const heading of headings) {
          const element = document.getElementById(heading.id)
          if (!element) continue
          if (element.getBoundingClientRect().top <= 120) current = heading.id
          else break
        }
        setActive(current)
      })
    }
    window.addEventListener("scroll", onScroll, { passive: true })

    return () => {
      observer.disconnect()
      window.removeEventListener("scroll", onScroll)
      if (frame) window.cancelAnimationFrame(frame)
    }
  }, [headings])

  const copyLink = useCallback(async (id: string) => {
    const url = `${window.location.origin}${window.location.pathname}#${id}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(id)
      window.setTimeout(() => setCopied(null), 1600)
    } catch {
      // Clipboard blocked (insecure context, permission denied). The heading's
      // own anchor still works, so this is not worth an error dialog.
    }
  }, [])

  // Prompt 54 Part 2: fewer than three headings is not a table of contents, it
  // is noise next to a short article.
  if (headings.length < 3) return null

  const activeText = headings.find((heading) => heading.id === active)?.text ?? headings[0]?.text ?? ""

  const links = (onNavigate?: () => void) => (
    <ul className="space-y-1.5 text-sm">
      {headings.map((heading) => (
        <li key={heading.id} className={`group flex items-baseline gap-1 ${heading.level === 3 ? "pl-3" : ""}`}>
          <a
            href={`#${heading.id}`}
            onClick={onNavigate}
            aria-current={active === heading.id ? "location" : undefined}
            className={
              active === heading.id
                ? "flex-1 border-l-2 border-primary pl-3 font-medium text-foreground"
                : "flex-1 border-l-2 border-transparent pl-3 text-muted-foreground hover:text-foreground"
            }
          >
            {heading.text}
          </a>
          <button
            type="button"
            onClick={() => void copyLink(heading.id)}
            aria-label={`Copy link to ${heading.text}`}
            title="Copy link to this section"
            className="shrink-0 rounded p-1 text-muted-foreground opacity-0 transition-opacity hover:text-primary focus-visible:opacity-100 group-hover:opacity-100"
          >
            {copied === heading.id ? (
              <span aria-hidden="true" className="text-[10px] font-semibold text-primary">Copied</span>
            ) : (
              <svg aria-hidden="true" viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth="2">
                <path d="M10 13a5 5 0 0 0 7 0l2-2a5 5 0 0 0-7-7l-1 1" />
                <path d="M14 11a5 5 0 0 0-7 0l-2 2a5 5 0 0 0 7 7l1-1" />
              </svg>
            )}
          </button>
        </li>
      ))}
    </ul>
  )

  return (
    <>
      <nav aria-label="On this page" className="mb-6 xl:hidden print:hidden">
        <details className="rounded-xl border border-border bg-card/50 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">
            On this page
            <span className="ml-1 font-normal text-muted-foreground">· {activeText}</span>
          </summary>
          <div className="mt-3">{links()}</div>
        </details>
      </nav>
      <nav aria-label="On this page" className="sticky top-24 hidden max-h-[70vh] overflow-auto xl:block print:hidden">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">On this page</p>
        {links()}
      </nav>
    </>
  )
}
