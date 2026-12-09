"use client"

import { useMemo, useState } from "react"
import type { Editor } from "@tiptap/core"
import { documentSections, moveSection } from "@/lib/studio/outline"
import type { StudioDoc } from "@/lib/studio/schema"

/**
 * The outline: every heading in the article, with the words under it.
 *
 * Reordering is the point. Dragging a section moves the heading and its body
 * together, so a writer can restructure an article without cutting and pasting
 * it. Drag is not the only way: each row has up and down buttons, because a
 * phone has no hover and dragging in a scrolled list is awkward with a keyboard
 * open. Both paths call the same move.
 */
export function OutlinePanel({
  doc,
  editor,
  readOnly,
  onReveal,
}: {
  doc: StudioDoc
  editor: Editor | null
  readOnly?: boolean
  /** Called before jumping, so a hidden editor can be shown first. */
  onReveal?: () => void
}) {
  const sections = useMemo(() => documentSections(doc), [doc])
  const [dragging, setDragging] = useState<number | null>(null)
  const [over, setOver] = useState<number | null>(null)

  const move = (from: number, to: number) => {
    if (!editor || readOnly) return
    const content = moveSection(doc, from, to)
    if (!content) return
    const { state, view } = editor
    const next = state.schema.nodeFromJSON({ type: "doc", content })
    // One transaction, so a reorder is a single undo step.
    const tr = state.tr.replaceWith(0, state.doc.content.size, next.content)
    view.dispatch(tr.scrollIntoView())
    view.focus()
  }

  const jump = (index: number) => {
    if (!editor || index < 0) return
    // On a phone the outline is its own pane, so the document is hidden until
    // we ask for it. Focus and measurement only work once it is on screen.
    onReveal?.()
    requestAnimationFrame(() => {
      editor.chain().focus().setTextSelection(index + 1).run()
      const coords = editor.view.coordsAtPos(index + 1)
      const scroller = document.scrollingElement
      if (scroller) scroller.scrollTo({ top: scroller.scrollTop + coords.top - 140, behavior: "smooth" })
    })
  }

  if (sections.length === 0) {
    return <p className="px-1 py-3 text-sm text-muted-foreground">Add a heading and the outline appears here.</p>
  }

  return (
    <div className="space-y-1">
      <p className="px-1 pb-1 text-[11px] uppercase tracking-wide text-muted-foreground">
        {sections.length} section{sections.length === 1 ? "" : "s"}
      </p>
      <ol className="space-y-1">
        {sections.map((section, position) => (
          <li
            key={`${section.index}-${section.title}`}
            draggable={!readOnly}
            onDragStart={() => setDragging(position)}
            onDragOver={(event) => {
              if (readOnly) return
              event.preventDefault()
              setOver(position)
            }}
            onDragEnd={() => {
              setDragging(null)
              setOver(null)
            }}
            onDrop={(event) => {
              event.preventDefault()
              if (dragging !== null) move(dragging, position)
              setDragging(null)
              setOver(null)
            }}
            className={`flex items-start gap-1 rounded-md border px-2 py-1.5 text-sm ${
              over === position && dragging !== null ? "border-primary bg-primary/10" : "border-transparent"
            } ${dragging === position ? "opacity-50" : ""}`}
          >
            <button
              type="button"
              onClick={() => jump(section.index)}
              className="min-w-0 flex-1 text-left"
              title="Jump to this section"
            >
              <span
                className={`block truncate ${section.level <= 2 ? "font-medium" : "pl-3 text-muted-foreground"}`}
              >
                {section.title}
              </span>
              <span className="text-[11px] text-muted-foreground">
                {section.words} word{section.words === 1 ? "" : "s"}
              </span>
            </button>
            {readOnly || !section.movable ? null : (
              <span className="flex shrink-0 flex-col">
                <button
                  type="button"
                  aria-label={`Move ${section.title} up`}
                  disabled={position === 0}
                  onClick={() => move(position, position - 1)}
                  className="studio-tap rounded px-1 text-muted-foreground disabled:opacity-30"
                >
                  ↑
                </button>
                <button
                  type="button"
                  aria-label={`Move ${section.title} down`}
                  disabled={position === sections.length - 1}
                  onClick={() => move(position, position + 1)}
                  className="studio-tap rounded px-1 text-muted-foreground disabled:opacity-30"
                >
                  ↓
                </button>
              </span>
            )}
          </li>
        ))}
      </ol>
    </div>
  )
}
