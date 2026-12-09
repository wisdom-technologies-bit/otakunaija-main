"use client"

import { useState } from "react"

type VideoFacadeProps = {
  poster: string
  src: string
  /** e.g. "2:39" */
  duration: string
  title: string
}

/**
 * Zero-network video facade: the poster is the only thing the page loads, and
 * the MP4 is only requested when someone presses play. That keeps the page's
 * initial weight and LCP clean, and it means no third-party iframe on a page we
 * want indexed.
 */
export function VideoFacade({ poster, src, duration, title }: VideoFacadeProps) {
  const [playing, setPlaying] = useState(false)

  return (
    <div className="aaa-video">
      {playing ? (
        <video
          controls
          autoPlay
          playsInline
          preload="auto"
          poster={poster}
          aria-label={title}
        >
          <source src={src} type="video/mp4" />
          Your browser cannot play this video.{" "}
          <a href={src}>Download it instead.</a>
        </video>
      ) : (
        <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={poster} alt="" width={960} height={540} loading="lazy" decoding="async" />
          <button
            type="button"
            className="aaa-video__facade"
            onClick={() => setPlaying(true)}
            aria-label={`Play video: ${title}`}
          >
            <span className="aaa-video__play" aria-hidden="true">
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M8 5v14l11-7z" />
              </svg>
            </span>
            <span className="aaa-video__meta">
              <span>Play</span>
              <span aria-hidden="true">·</span>
              <span>{duration}</span>
            </span>
          </button>
        </>
      )}
    </div>
  )
}
