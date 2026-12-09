"use client"

import { useState } from "react"
import { EPISODES, type Episode, type VibeKey } from "@/lib/bergamo"

/**
 * "Pick your vibe": three mood buttons that spotlight one of the free samples.
 *
 * The state lives here rather than in the page so the buttons and the cards can
 * respond together: the chosen card keeps full contrast, the others step back,
 * and a polite live region announces what was matched. Choosing nothing is a
 * valid state, and pressing the active button again clears it.
 */

function Facade({ episode }: { episode: Episode }) {
  const [playing, setPlaying] = useState(false)

  if (playing) {
    return (
      <div className="rd-thumb">
        <iframe
          src={`https://www.youtube-nocookie.com/embed/${episode.youtubeId}?autoplay=1&rel=0&modestbranding=1`}
          title={`${episode.show} ${episode.episode} on YouTube`}
          allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
          allowFullScreen
          loading="lazy"
        />
      </div>
    )
  }

  return (
    <div className="rd-thumb">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={episode.poster}
        alt={`Thumbnail for ${episode.show} ${episode.episode}`}
        width={960}
        height={540}
        loading="lazy"
        decoding="async"
      />
      <button
        type="button"
        className="rd-facade"
        onClick={() => setPlaying(true)}
        aria-label={`Play ${episode.show} ${episode.episode} here`}
      >
        <span className="rd-facade__play" aria-hidden="true">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M8 5v14l11-7z" />
          </svg>
        </span>
      </button>
    </div>
  )
}

export function VibePicker() {
  const [active, setActive] = useState<VibeKey | null>(null)
  const matched = EPISODES.find((e) => e.key === active)

  return (
    <div>
      <div className="rd-vibes" role="group" aria-label="Choose the kind of show you want">
        {EPISODES.map((episode) => (
          <button
            key={episode.key}
            type="button"
            className="rd-vibe"
            aria-pressed={active === episode.key}
            onClick={() => setActive(active === episode.key ? null : episode.key)}
          >
            <span className="rd-vibe__mood">Mood</span>
            <span className="rd-vibe__title">{episode.mood}</span>
            <span className="rd-vibe__sub">{episode.moodSub}</span>
          </button>
        ))}
      </div>

      <p className="rd-vibe-status" aria-live="polite">
        {matched
          ? `Matched: ${matched.show} ${matched.episode}, ${matched.hosts}.`
          : "No filter: all three samples are below."}
      </p>

      <div className="rd-grid">
        {EPISODES.map((episode) => {
          const isActive = active === episode.key
          const isDim = active !== null && !isActive
          return (
            <article
              key={episode.key}
              className="rd-card"
              data-active={isActive}
              data-dim={isDim}
              aria-labelledby={`ep-${episode.key}`}
            >
              {isActive ? <span className="rd-card__match">Your match</span> : null}
              <Facade episode={episode} />
              <div className="rd-card__body">
                <div className="rd-card__top">
                  <span>{episode.episode}</span>
                  <span>{episode.format}</span>
                </div>
                <h3 className="rd-card__title" id={`ep-${episode.key}`}>
                  {episode.show}
                </h3>
                <p className="rd-card__host">{episode.hosts}</p>
                <p className="rd-card__desc">{episode.blurb}</p>
                <div className="rd-tags">
                  <span className="rd-tag" data-amber={episode.hasEnglish ? "" : undefined}>
                    {episode.subtitles}
                  </span>
                  <span className="rd-tag">Free first half</span>
                </div>
                <a
                  className="rd-card__cta"
                  href={`https://www.youtube.com/watch?v=${episode.youtubeId}`}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  Watch on YouTube
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
                    <path d="M7 17L17 7M17 7H9M17 7v8" strokeLinecap="round" strokeLinejoin="round" />
                  </svg>
                </a>
              </div>
            </article>
          )
        })}
      </div>
    </div>
  )
}
