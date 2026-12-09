"use client"

import { useState } from "react"

/**
 * Construction sheet for the feature page.
 *
 * This is not a student's drawing and it is not presented as one: it is a
 * textbook diagram of the proportions Japanese instructors teach (cranium
 * sphere, jaw, the eye line, the three-eye width, the ear line), with a red-pen
 * layer on top showing the kind of correction an instructor draws on your work.
 *
 * Two layers can be toggled, so the reader can see the same face with and
 * without the guidelines. Pure inline SVG: no image request, no layout shift,
 * and it stays sharp at any size.
 */
export function ConstructionFigure() {
  const [guides, setGuides] = useState(true)
  const [redPen, setRedPen] = useState(true)

  return (
    <figure className="aaa-figure">
      <div className="aaa-toggles" role="group" aria-label="Diagram layers">
        <button
          type="button"
          className="aaa-toggle"
          aria-pressed={guides}
          onClick={() => setGuides((v) => !v)}
        >
          Construction lines
        </button>
        <button
          type="button"
          className="aaa-toggle"
          aria-pressed={redPen}
          onClick={() => setRedPen((v) => !v)}
        >
          Red pen
        </button>
      </div>

      <svg
        className="aaa-canvas"
        viewBox="0 0 420 470"
        role="img"
        aria-labelledby="aaa-figure-title aaa-figure-desc"
        preserveAspectRatio="xMidYMid meet"
      >
        <title id="aaa-figure-title">Anime face construction sheet with red-pen corrections</title>
        <desc id="aaa-figure-desc">
          A technical drawing of an anime face built from a cranium circle, a jaw, a centre line, an eye
          line and three eye widths, with red-pen notes marking where the chin, eyes and shoulders
          should sit.
        </desc>

        <defs>
          <pattern id="aaa-grid" width="20" height="20" patternUnits="userSpaceOnUse">
            <path d="M20 0H0V20" fill="none" stroke="rgba(20,20,22,0.07)" strokeWidth="1" />
          </pattern>
          <marker id="aaa-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
            <path d="M0 0 L10 5 L0 10 z" fill="#d93829" />
          </marker>
        </defs>

        <rect width="420" height="470" fill="url(#aaa-grid)" />

        {/* ---- construction lines ---- */}
        <g className="aaa-layer" data-on={guides} stroke="#9a9aa2" strokeWidth="1.4" fill="none" strokeDasharray="5 5">
          <circle cx="210" cy="176" r="94" />
          <line x1="210" y1="34" x2="210" y2="400" />
          <line x1="96" y1="212" x2="324" y2="212" />
          <line x1="96" y1="104" x2="324" y2="104" strokeDasharray="2 6" />
          <line x1="128" y1="212" x2="128" y2="330" strokeDasharray="2 6" />
          <line x1="292" y1="212" x2="292" y2="330" strokeDasharray="2 6" />
          <path d="M158 212 h52 M210 212 h52" strokeDasharray="1 5" />
          <path d="M136 316 L210 352 L284 316" strokeDasharray="4 6" />
          <path d="M100 212 h-14 M320 212 h14" />
        </g>

        {/* ---- the drawing itself ---- */}
        <g fill="none" stroke="#141416" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
          {/* cranium + jaw */}
          <path d="M116 176 C116 108 156 82 210 82 C264 82 304 108 304 176 C304 236 300 268 276 296 C254 322 232 336 210 336 C188 336 166 322 144 296 C120 268 116 236 116 176 Z" />
          {/* hairline / fringe */}
          <path d="M118 168 C126 122 158 96 196 92 C186 108 178 122 176 136 C190 122 206 112 224 108 C214 122 208 134 206 146 C222 136 240 132 256 132 C248 142 242 152 240 162 C256 156 274 156 288 162" />
          {/* eyes */}
          <path d="M152 214 C164 200 188 200 200 214 C188 226 164 226 152 214 Z" />
          <path d="M220 214 C232 200 256 200 268 214 C256 226 232 226 220 214 Z" />
          <path d="M176 208 v12 M244 208 v12" strokeWidth="1.6" />
          {/* brows */}
          <path d="M152 192 C166 184 188 184 200 190" strokeWidth="2" />
          <path d="M220 190 C232 184 254 184 268 192" strokeWidth="2" />
          {/* nose and mouth */}
          <path d="M210 228 L204 244 L214 244" strokeWidth="1.8" />
          <path d="M194 268 C202 274 218 274 226 268" strokeWidth="2" />
          {/* neck and shoulders */}
          <path d="M182 330 L182 362 M238 330 L238 362" />
          <path d="M104 424 C116 386 152 368 210 368 C268 368 304 386 316 424" />
          {/* ears */}
          <path d="M116 198 C108 200 108 224 118 226" strokeWidth="2" />
          <path d="M304 198 C312 200 312 224 302 226" strokeWidth="2" />
        </g>

        {/* ---- red pen ---- */}
        <g className="aaa-layer" data-on={redPen} stroke="#d93829" strokeWidth="2.2" fill="none" strokeLinecap="round">
          {/* corrected jaw: chin sits higher */}
          <path d="M150 300 C172 328 190 340 210 340 C230 340 248 328 270 300" strokeDasharray="0" opacity="0.85" />
          <path d="M210 336 L210 350" strokeWidth="2.6" />
          <path d="M198 344 L222 344" strokeWidth="2.6" />
          {/* eye line call-out */}
          <circle cx="176" cy="214" r="16" strokeWidth="1.8" strokeDasharray="4 4" />
          <path d="M92 268 C104 252 118 240 138 232" markerEnd="url(#aaa-arrow)" strokeWidth="1.8" />
          {/* three-eye width bracket */}
          <path d="M158 246 L210 246 M210 246 L262 246" strokeWidth="1.6" />
          <path d="M158 240 v12 M210 240 v12 M262 240 v12" strokeWidth="1.6" />
          {/* shoulder correction */}
          <path d="M104 424 C120 392 150 376 190 374" strokeWidth="1.8" strokeDasharray="6 5" />
        </g>

        <g className="aaa-layer" data-on={redPen} fill="#d93829" fontFamily="var(--font-aaa-hand), cursive" fontWeight="600">
          <text x="30" y="290" fontSize="21" transform="rotate(-3 30 290)">
            eye line
          </text>
          <text x="286" y="262" fontSize="19">
            1 eye
          </text>
          <text x="226" y="360" fontSize="19">
            chin, not lower
          </text>
          <text x="34" y="410" fontSize="19" transform="rotate(-2 34 410)">
            shoulder angle
          </text>
        </g>
      </svg>

      <figcaption>
        Diagram drawn for this guide, not a student&apos;s work. This is the construction an instructor
        checks first: cranium, jaw, eye line and eye width. On a real submission the same marks arrive
        in red pen, drawn on top of your own drawing.
      </figcaption>
    </figure>
  )
}
