"use client"

import { useEffect, useState } from "react"

type Heading = { id: string; text: string; level: number }

/**
 * Table of contents for JSON articles.
 *
 * Desktop: a sticky rail that highlights the section you are reading.
 * Mobile: a collapsed <details> block at the top of the article.
 * One IntersectionObserver, no scroll handler, no dependencies.
 */
export function ArticleToc({ headings }: { headings: Heading[] }) {
  const [active, setActive] = useState<string>(headings[0]?.id ?? "")

  useEffect(() => {
    if (headings.length === 0) return
    const elements = headings
      .map((heading) => document.getElementById(heading.id))
      .filter((element): element is HTMLElement => Boolean(element))
    if (elements.length === 0) return

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((entry) => entry.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)
        if (visible[0]?.target.id) setActive(visible[0].target.id)
      },
      { rootMargin: "-15% 0px -70% 0px", threshold: [0, 1] },
    )
    elements.forEach((element) => observer.observe(element))
    return () => observer.disconnect()
  }, [headings])

  if (headings.length < 2) return null

  const links = (onNavigate?: () => void) => (
    <ul className="space-y-1.5 text-sm">
      {headings.map((heading) => (
        <li key={heading.id} className={heading.level === 3 ? "pl-3" : undefined}>
          <a
            href={`#${heading.id}`}
            onClick={onNavigate}
            aria-current={active === heading.id ? "location" : undefined}
            className={
              active === heading.id
                ? "block border-l-2 border-primary pl-3 font-medium text-foreground"
                : "block border-l-2 border-transparent pl-3 text-muted-foreground hover:text-foreground"
            }
          >
            {heading.text}
          </a>
        </li>
      ))}
    </ul>
  )

  return (
    <>
      <nav aria-label="On this page" className="mb-6 xl:hidden">
        <details className="rounded-xl border border-border bg-card/50 px-4 py-3">
          <summary className="cursor-pointer text-sm font-semibold">On this page</summary>
          <div className="mt-3">{links()}</div>
        </details>
      </nav>
      <nav aria-label="On this page" className="sticky top-24 hidden max-h-[70vh] overflow-auto xl:block">
        <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">On this page</p>
        {links()}
      </nav>
    </>
  )
}
