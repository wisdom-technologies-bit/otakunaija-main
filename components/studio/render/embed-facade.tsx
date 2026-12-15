"use client"

import { useState } from "react"

/**
 * Facade for third-party embeds. The provider's script and iframe load ONLY
 * after a click, so an article with five videos still ships zero third-party
 * JavaScript on load.
 */
export function EmbedFacade({ provider, id, hash }: { provider: string; id: string; hash?: string }) {
  const [playing, setPlaying] = useState(false)
  const safeId = /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : ""
  const label =
    provider === "youtube" ? "YouTube video" : provider === "vimeo" ? "Vimeo video" : "X post"

  if (!safeId) return null

  if (playing) {
    const safeHash = hash && /^[A-Za-z0-9]{6,32}$/.test(hash) ? hash : ""
    const src =
      provider === "youtube"
        ? `https://www.youtube-nocookie.com/embed/${safeId}?autoplay=1`
        : provider === "vimeo"
          ? `https://player.vimeo.com/video/${safeId}?autoplay=1&dnt=1${safeHash ? `&h=${safeHash}` : ""}`
          : `https://platform.twitter.com/embed/Tweet.html?id=${safeId}`
    return (
      <div className="my-6 aspect-video w-full overflow-hidden rounded-xl border border-border">
        <iframe
          src={src}
          title={label}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; picture-in-picture"
          allowFullScreen
          className="h-full w-full"
        />
      </div>
    )
  }

  return (
    <button
      type="button"
      onClick={() => setPlaying(true)}
      className="my-6 flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 text-sm font-medium hover:bg-muted"
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">▶</span>
      Play {label}
      <span className="text-xs font-normal text-muted-foreground">Loads from {provider} after you tap play</span>
    </button>
  )
}
