"use client"

import { useCallback, useEffect, useId, useRef, useState } from "react"
import Image from "next/image"

/**
 * The BEFORE/AFTER comparison slider (prompt 54 Part 2.4).
 *
 * Three ways to move the divider, because a comparison is useless if the reader
 * cannot drag it:
 *   - pointer drag (mouse, pen, touch) through pointer events, with
 *     `touch-action: none` on the handle only, so the page still scrolls when a
 *     finger starts on the picture;
 *   - the arrow keys, Home and End on the handle, which is a real
 *     `role="slider"` with `aria-valuenow`;
 *   - a click anywhere on the frame, which jumps the divider there.
 *
 * Without JavaScript the component renders both pictures side by side with
 * their labels and credits, because the server output is that layout and the
 * slider only replaces it after mount. A reader on a broken script tag sees the
 * comparison, just not the reveal.
 */
export type CompareFrame = {
  src: string
  alt: string
  credit: string
  label: string
}

export function ImageCompare({
  title,
  before,
  after,
  width,
  height,
}: {
  title: string
  before: CompareFrame
  after: CompareFrame
  width: number
  height: number
}) {
  const [ready, setReady] = useState(false)
  const [position, setPosition] = useState(50)
  const frameRef = useRef<HTMLDivElement>(null)
  const dragging = useRef(false)
  const labelId = useId()

  // Only after mount: the server output stays the no-JS side-by-side layout.
  useEffect(() => setReady(true), [])

  const clamp = (value: number) => Math.min(100, Math.max(0, value))

  const setFromClientX = useCallback((clientX: number) => {
    const rect = frameRef.current?.getBoundingClientRect()
    if (!rect || rect.width === 0) return
    setPosition(clamp(((clientX - rect.left) / rect.width) * 100))
  }, [])

  useEffect(() => {
    if (!ready) return
    const onMove = (event: PointerEvent) => {
      if (!dragging.current) return
      event.preventDefault()
      setFromClientX(event.clientX)
    }
    const stop = () => {
      dragging.current = false
    }
    window.addEventListener("pointermove", onMove, { passive: false })
    window.addEventListener("pointerup", stop)
    window.addEventListener("pointercancel", stop)
    return () => {
      window.removeEventListener("pointermove", onMove)
      window.removeEventListener("pointerup", stop)
      window.removeEventListener("pointercancel", stop)
    }
  }, [ready, setFromClientX])

  if (!ready) {
    return (
      <figure className="my-8" data-image-compare-fallback>
        {title ? <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption> : null}
        <div className="grid gap-3 sm:grid-cols-2">
          {[before, after].map((frame) => (
            <div key={frame.label}>
              <div className="relative overflow-hidden rounded-xl border border-border" style={{ aspectRatio: `${width} / ${height}` }}>
                <Image src={frame.src} alt={frame.alt} width={width} height={height} sizes="(min-width: 640px) 45vw, 100vw" className="h-auto w-full object-cover" />
              </div>
              <p className="mt-1 text-xs font-semibold">{frame.label}</p>
              <p className="text-xs text-muted-foreground">Credit: {frame.credit}</p>
            </div>
          ))}
        </div>
      </figure>
    )
  }

  return (
    <figure className="my-8">
      {title ? <figcaption className="mb-2 text-sm font-semibold">{title}</figcaption> : null}
      <div
        ref={frameRef}
        className="reader-compare relative w-full select-none overflow-hidden rounded-xl border border-border"
        style={{ aspectRatio: `${width} / ${height}` }}
        onPointerDown={(event) => {
          // A tap on the picture moves the divider; the handle itself starts a drag.
          if ((event.target as HTMLElement).closest("[data-compare-handle]")) return
          setFromClientX(event.clientX)
        }}
      >
        <Image
          src={after.src}
          alt={after.alt}
          width={width}
          height={height}
          sizes="(min-width: 1024px) 760px, 100vw"
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 overflow-hidden" style={{ width: `${position}%` }}>
          <div className="relative h-full" style={{ width: `${(100 / Math.max(position, 0.01)) * 100}%` }}>
            <Image
              src={before.src}
              alt={before.alt}
              width={width}
              height={height}
              sizes="(min-width: 1024px) 760px, 100vw"
              className="h-full w-full object-cover"
            />
          </div>
        </div>

        <span className="pointer-events-none absolute left-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white">
          {before.label}
        </span>
        <span className="pointer-events-none absolute right-2 top-2 rounded bg-black/70 px-2 py-0.5 text-[11px] font-semibold text-white">
          {after.label}
        </span>

        <div
          data-compare-handle
          role="slider"
          tabIndex={0}
          aria-label={title || "Compare the two pictures"}
          aria-describedby={labelId}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(position)}
          aria-valuetext={`${Math.round(position)}% of ${before.label} showing`}
          onPointerDown={(event) => {
            event.preventDefault()
            dragging.current = true
            setFromClientX(event.clientX)
          }}
          onKeyDown={(event) => {
            const step = event.shiftKey ? 10 : 2
            if (event.key === "ArrowLeft" || event.key === "ArrowDown") {
              event.preventDefault()
              setPosition((value) => clamp(value - step))
            } else if (event.key === "ArrowRight" || event.key === "ArrowUp") {
              event.preventDefault()
              setPosition((value) => clamp(value + step))
            } else if (event.key === "Home") {
              event.preventDefault()
              setPosition(0)
            } else if (event.key === "End") {
              event.preventDefault()
              setPosition(100)
            }
          }}
          className="absolute inset-y-0 z-10 w-11 -translate-x-1/2 cursor-col-resize touch-none focus-visible:outline-none"
          style={{ left: `${position}%` }}
        >
          <span aria-hidden="true" className="absolute inset-y-0 left-1/2 w-0.5 -translate-x-1/2 bg-white shadow-[0_0_0_1px_rgba(0,0,0,0.35)]" />
          <span
            aria-hidden="true"
            className="absolute top-1/2 left-1/2 grid h-9 w-9 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border border-white/70 bg-black/70 text-white"
          >
            <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="M9 6l-5 6 5 6" />
              <path d="M15 6l5 6-5 6" />
            </svg>
          </span>
        </div>
      </div>
      <p id={labelId} className="mt-2 text-xs text-muted-foreground">
        <span className="font-semibold">{before.label}</span> — credit: {before.credit}.{" "}
        <span className="font-semibold">{after.label}</span> — credit: {after.credit}. Drag the divider, or focus it
        and use the arrow keys.
      </p>
    </figure>
  )
}
