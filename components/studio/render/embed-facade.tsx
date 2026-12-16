"use client"

import { useState } from "react"

/**
 * Facade for third-party embeds. The provider's script and iframe load ONLY
 * after a click, so an article with five embeds still ships zero third-party
 * JavaScript on load.
 *
 * A social post is not a video: it is a link with the provider's own card, so it
 * gets a portrait frame instead of a 16:9 player box.
 */
type Provider = "youtube" | "vimeo" | "x" | "instagram"

const PROVIDERS: Record<Provider, { label: string; host: string; frame: string; src: (id: string, hash?: string) => string }> = {
  youtube: {
    label: "YouTube video",
    host: "youtube-nocookie.com",
    frame: "aspect-video w-full",
    src: (id) => `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`,
  },
  vimeo: {
    label: "Vimeo video",
    host: "player.vimeo.com",
    frame: "aspect-video w-full",
    src: (id, hash) => `https://player.vimeo.com/video/${id}?autoplay=1&dnt=1${hash ? `&h=${hash}` : ""}`,
  },
  x: {
    label: "X post",
    host: "platform.twitter.com",
    frame: "aspect-[3/4] w-full max-w-md",
    src: (id) => `https://platform.twitter.com/embed/Tweet.html?id=${id}&dnt=true`,
  },
  instagram: {
    label: "Instagram post",
    host: "instagram.com",
    frame: "aspect-[4/5] w-full max-w-sm",
    src: (id) => `https://www.instagram.com/p/${id}/embed`,
  },
}

function providerFor(value: string): Provider | null {
  return value === "youtube" || value === "vimeo" || value === "x" || value === "instagram" ? value : null
}

export function EmbedFacade({ provider, id, hash }: { provider: string; id: string; hash?: string }) {
  const [playing, setPlaying] = useState(false)
  const known = providerFor(provider)
  const safeId = /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : ""
  const safeHash = hash && /^[A-Za-z0-9]{1,64}$/.test(hash) ? hash : undefined

  if (!known || !safeId) return null

  const config = PROVIDERS[known]

  if (playing) {
    return (
      <div className={`my-6 overflow-hidden rounded-xl border border-border ${config.frame}`}>
        <iframe
          src={config.src(safeId, safeHash)}
          title={config.label}
          loading="lazy"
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
      className={`my-6 flex flex-col items-center justify-center gap-2 rounded-xl border border-border bg-muted/40 text-sm font-medium hover:bg-muted ${config.frame}`}
    >
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-primary text-primary-foreground">▶</span>
      Play {config.label}
      <span className="text-xs font-normal text-muted-foreground">Loads from {config.host} after you tap play</span>
    </button>
  )
}
