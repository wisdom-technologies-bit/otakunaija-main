"use client"

import { useId, useState } from "react"

type RedPenSliderProps = {
  beforeSrc: string
  afterSrc: string
  beforeAlt: string
  afterAlt: string
}

/**
 * Draggable before/after viewer for the red-pen feedback sample.
 *
 * The control is a real range input stretched over the artwork, so it works
 * with a mouse, a finger, and the arrow keys, and screen readers announce it as
 * a slider. The corrected image is revealed with clip-path rather than a
 * second scrolled pane, which keeps both images aligned to the pixel.
 */
export function RedPenSlider({ beforeSrc, afterSrc, beforeAlt, afterAlt }: RedPenSliderProps) {
  const [pos, setPos] = useState(52)
  const id = useId()

  return (
    <div className="aaa-ba">
      <div className="aaa-ba__stage">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          className="aaa-ba__img"
          src={beforeSrc}
          alt={beforeAlt}
          width={1200}
          height={1277}
          loading="lazy"
          decoding="async"
        />
        <div className="aaa-ba__reveal" style={{ clipPath: `inset(0 0 0 ${pos}%)` }} aria-hidden="true">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="aaa-ba__img" src={afterSrc} alt={afterAlt} width={1200} height={1277} loading="lazy" decoding="async" />
        </div>

        <span className="aaa-ba__tag aaa-ba__tag--left" aria-hidden="true">
          Submitted
        </span>
        <span className="aaa-ba__tag aaa-ba__tag--right" aria-hidden="true">
          Marked
        </span>

        <div className="aaa-ba__handle" style={{ left: `${pos}%` }} aria-hidden="true">
          <span className="aaa-ba__grip">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" aria-hidden="true">
              <path d="M9 6l-5 6 5 6M15 6l5 6-5 6" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </span>
        </div>

        <label className="aaa-sr-only" htmlFor={id}>
          Reveal the instructor&apos;s red-pen corrections
        </label>
        <input
          id={id}
          className="aaa-ba__range"
          type="range"
          min={0}
          max={100}
          step={1}
          value={pos}
          onChange={(e) => setPos(Number(e.target.value))}
        />
      </div>
      <p className="aaa-ba__hint">
        <span className="aaa-hand">drag the red line</span> to see what came back
      </p>
    </div>
  )
}
