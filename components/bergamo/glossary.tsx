"use client"

import { useState } from "react"
import { GLOSSARY } from "@/lib/bergamo"

/**
 * Tap-to-reveal glossary. The chips are buttons with aria-expanded, and the
 * panel below is a live region, so it works the same with a thumb, a mouse or a
 * keyboard. One term is open at a time, and pressing it again closes it.
 */
export function Glossary() {
  const [open, setOpen] = useState<string | null>(null)
  const current = GLOSSARY.find((g) => g.term === open)

  return (
    <div>
      <div className="rd-gloss">
        {GLOSSARY.map((g) => (
          <button
            key={g.term}
            type="button"
            className="rd-chip"
            aria-expanded={open === g.term}
            aria-controls="gloss-panel"
            onClick={() => setOpen(open === g.term ? null : g.term)}
          >
            {g.term}
            <span aria-hidden="true">{g.jp}</span>
          </button>
        ))}
      </div>

      <div className="rd-gloss-panel" id="gloss-panel" aria-live="polite">
        {current ? (
          <>
            <div className="rd-gloss-panel__term">
              {current.term}
              <span className="rd-gloss-panel__jp">{current.jp}</span>
            </div>
            <p>{current.def}</p>
          </>
        ) : (
          <p className="rd-gloss-panel__hint">
            Pick a term. These are the words that come up in the first ten minutes of almost any
            seiyū radio show.
          </p>
        )}
      </div>
    </div>
  )
}
