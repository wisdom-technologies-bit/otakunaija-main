"use client"

/**
 * Hover cards for entity mentions in an article.
 *
 * Loaded lazily (see mention-cards-lazy.tsx): the article page itself ships no
 * JavaScript for this, and a reader who never points at a mention never
 * downloads it.
 *
 * Behaviour:
 *  - mouse: hovering a mention shows its card after a short delay, so sweeping
 *    the cursor across a paragraph does not flash cards;
 *  - keyboard: focusing a mention link shows the card, Escape dismisses it;
 *  - touch: nothing appears. A tap follows the link, which is the whole point of
 *    a mention. There is no hover to fake and no popover to trap.
 *
 * The card is fetched once per entity id and kept for the session.
 */

import { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"

type Card = {
  id: number
  type: string
  typeLabel: string
  name: string
  nativeName: string | null
  year: number | null
  summary: string | null
  imageUrl: string | null
  href: string
}

export default function MentionCards() {
  const [card, setCard] = useState<{ data: Card; top: number; left: number } | null>(null)
  const cache = useRef(new Map<number, Card>())
  const timer = useRef<number | null>(null)
  const current = useRef<HTMLAnchorElement | null>(null)

  const hide = useCallback(() => {
    if (timer.current) window.clearTimeout(timer.current)
    current.current = null
    setCard(null)
  }, [])

  useEffect(() => {
    const load = async (id: number): Promise<Card | null> => {
      const cached = cache.current.get(id)
      if (cached) return cached
      try {
        const response = await fetch(`/api/entities/card?id=${id}`)
        if (!response.ok) return null
        const data = (await response.json()) as Card
        cache.current.set(id, data)
        return data
      } catch {
        return null
      }
    }

    const show = async (anchor: HTMLAnchorElement) => {
      const id = Number(anchor.dataset.entityId)
      if (!Number.isInteger(id) || id <= 0) return
      const data = await load(id)
      if (!data) return
      const box = anchor.getBoundingClientRect()
      const width = 320
      const left = Math.min(Math.max(8, box.left), window.innerWidth - width - 8)
      // Above the link when there is no room below it.
      const below = box.bottom + 8
      const top = below + 150 > window.innerHeight ? Math.max(8, box.top - 158) : below
      current.current = anchor
      setCard({ data, top, left })
    }

    const onOver = (event: MouseEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a.entity-mention")
      if (!target || target === current.current) return
      if (timer.current) window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => void show(target), 220)
    }

    const onOut = (event: MouseEvent) => {
      const target = (event.target as HTMLElement | null)?.closest("a.entity-mention")
      if (!target) return
      hide()
    }

    const onFocusIn = (event: FocusEvent) => {
      const target = (event.target as HTMLElement | null)?.closest<HTMLAnchorElement>("a.entity-mention")
      if (target) void show(target)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide()
    }

    // The very first hover is what loads this island, so that hover happened
    // before these listeners existed. If the pointer is already resting on a
    // mention, show its card now instead of waiting for a second hover.
    const alreadyUnder = document.querySelector<HTMLAnchorElement>("a.entity-mention:hover")
    if (alreadyUnder) void show(alreadyUnder)

    document.addEventListener("mouseover", onOver)
    document.addEventListener("mouseout", onOut)
    document.addEventListener("focusin", onFocusIn)
    document.addEventListener("keydown", onKeyDown)
    window.addEventListener("scroll", hide, { passive: true })
    return () => {
      document.removeEventListener("mouseover", onOver)
      document.removeEventListener("mouseout", onOut)
      document.removeEventListener("focusin", onFocusIn)
      document.removeEventListener("keydown", onKeyDown)
      window.removeEventListener("scroll", hide)
      if (timer.current) window.clearTimeout(timer.current)
    }
  }, [hide])

  if (!card) return null

  return (
    <div
      className="fixed z-40 hidden w-80 rounded-xl border border-border bg-popover p-3 shadow-xl sm:block"
      style={{ top: card.top, left: card.left }}
      // The link it describes is focusable and carries the name; this card is
      // a convenience, so it must not steal focus or announce itself twice.
      aria-hidden="true"
      onMouseLeave={hide}
    >
      <div className="flex gap-3">
        {card.data.imageUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={card.data.imageUrl} alt="" className="h-20 w-14 shrink-0 rounded object-cover" loading="lazy" />
        ) : null}
        <div className="min-w-0">
          <p className="text-[11px] uppercase tracking-wide text-muted-foreground">
            {card.data.typeLabel}
            {card.data.year ? ` · ${card.data.year}` : ""}
          </p>
          <p className="truncate text-sm font-semibold">{card.data.name}</p>
          {card.data.nativeName ? (
            <p className="truncate text-xs text-muted-foreground">{card.data.nativeName}</p>
          ) : null}
          {card.data.summary ? (
            <p className="mt-1 line-clamp-3 text-xs text-muted-foreground">{card.data.summary}</p>
          ) : null}
        </div>
      </div>
      <Link href={card.data.href} className="mt-2 inline-block text-xs font-medium text-primary underline" tabIndex={-1}>
        Open the topic page
      </Link>
    </div>
  )
}
