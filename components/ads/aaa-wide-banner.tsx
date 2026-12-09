import Link from "next/link"

/**
 * Desktop partner strip for the Anime Art Academy page.
 *
 * In-flow, never fixed, and never above the fold: a 728x90 banner inside a thin
 * ruled box with a small "Partner" label, so it reads as a labelled placement
 * rather than a trap. Hidden below md, where the slide-out 320x50 banner
 * handles the same job without covering text.
 */
export function AaaWideBanner({ className = "" }: { className?: string }) {
  return (
    <aside className={`hidden md:block ${className}`} aria-label="Partner placement">
      <div className="mx-auto max-w-7xl px-4 py-7 md:px-6">
        <div className="flex items-center justify-center gap-4 rounded-lg border border-border/60 bg-card/30 px-4 py-3">
          <span className="shrink-0 font-mono text-[10px] font-medium uppercase tracking-[0.2em] text-muted-foreground">
            Partner
          </span>
          <Link
            href="/learn-how-to-draw-anime"
            aria-label="Learn how to draw anime with Anime Art Academy"
            className="block w-full max-w-[728px]"
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src="/partners/anime-art-academy/wide-banner-blue.webp"
              alt="Anime Art Academy, Japanese artists teaching anime and manga drawing online"
              width={728}
              height={90}
              loading="lazy"
              decoding="async"
              className="block h-auto w-full rounded"
            />
          </Link>
        </div>
      </div>
    </aside>
  )
}
