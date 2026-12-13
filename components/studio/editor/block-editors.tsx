"use client"

/**
 * In-place editors for the three Stage 3 layout blocks.
 *
 * These are TipTap node views, so the block is edited where it sits in the
 * article rather than in a dialog that has to track a position. Every change
 * goes through `updateAttributes`, which means one undo step per edit and the
 * same validated shape the server will see.
 *
 * They are deliberately plain inputs: no rich text, no nesting, because the
 * value of these blocks is that the data is boring and the reader renders it
 * from data alone.
 */

import { useState } from "react"
import { NodeViewWrapper, type NodeViewProps } from "@tiptap/react"
import { Plus, Trash2 } from "lucide-react"
import { LibraryPicker } from "@/components/studio/media/library-picker"

type InfoboxRow = { label: string; value: string }
type TimelineItem = { date: string; label: string; detail: string }
type ComparisonRow = { label: string; values: string[] }

const inputClass =
  "w-full rounded border border-border bg-background px-2 py-1 text-sm outline-none focus:border-primary"

function Shell({
  title,
  onTitle,
  hint,
  children,
}: {
  title: string
  onTitle: (value: string) => void
  hint: string
  children: React.ReactNode
}) {
  return (
    <div className="my-4 rounded-xl border border-dashed border-border bg-muted/30 p-3">
      <div className="flex items-center gap-2">
        <input
          value={title}
          onChange={(event) => onTitle(event.target.value)}
          placeholder={hint}
          aria-label={`${hint} title`}
          className={inputClass}
        />
      </div>
      <div className="mt-2 space-y-1.5">{children}</div>
    </div>
  )
}

function RemoveButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground"
    >
      <Trash2 className="h-3.5 w-3.5" />
    </button>
  )
}

function AddButton({ onClick, label }: { onClick: () => void; label: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex items-center gap-1 rounded border border-border px-2 py-1 text-xs font-medium hover:bg-muted"
    >
      <Plus className="h-3 w-3" /> {label}
    </button>
  )
}

export function InfoboxView({ node, updateAttributes }: NodeViewProps) {
  const rows = (node.attrs.rows ?? []) as InfoboxRow[]
  const setRows = (next: InfoboxRow[]) => updateAttributes({ rows: next })

  return (
    <NodeViewWrapper>
      <Shell title={String(node.attrs.title ?? "")} onTitle={(title) => updateAttributes({ title })} hint="Fact box title">
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <input
              value={row.label}
              onChange={(event) => setRows(rows.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)))}
              placeholder="Label"
              aria-label={`Row ${index + 1} label`}
              className={inputClass}
            />
            <input
              value={row.value}
              onChange={(event) => setRows(rows.map((item, i) => (i === index ? { ...item, value: event.target.value } : item)))}
              placeholder="Value"
              aria-label={`Row ${index + 1} value`}
              className={inputClass}
            />
            <RemoveButton onClick={() => setRows(rows.filter((_, i) => i !== index))} label={`Remove row ${index + 1}`} />
          </div>
        ))}
        <AddButton onClick={() => setRows([...rows, { label: "", value: "" }])} label="Add row" />
      </Shell>
    </NodeViewWrapper>
  )
}

export function TimelineView({ node, updateAttributes }: NodeViewProps) {
  const items = (node.attrs.items ?? []) as TimelineItem[]
  const setItems = (next: TimelineItem[]) => updateAttributes({ items: next })

  return (
    <NodeViewWrapper>
      <Shell title={String(node.attrs.title ?? "")} onTitle={(title) => updateAttributes({ title })} hint="Timeline title">
        {items.map((item, index) => (
          <div key={index} className="flex items-start gap-1.5">
            <input
              value={item.date}
              onChange={(event) => setItems(items.map((entry, i) => (i === index ? { ...entry, date: event.target.value } : entry)))}
              placeholder="2024-04"
              aria-label={`Entry ${index + 1} date`}
              className={`${inputClass} w-28`}
            />
            <input
              value={item.label}
              onChange={(event) => setItems(items.map((entry, i) => (i === index ? { ...entry, label: event.target.value } : entry)))}
              placeholder="What happened"
              aria-label={`Entry ${index + 1} label`}
              className={inputClass}
            />
            <input
              value={item.detail ?? ""}
              onChange={(event) => setItems(items.map((entry, i) => (i === index ? { ...entry, detail: event.target.value } : entry)))}
              placeholder="Detail (optional)"
              aria-label={`Entry ${index + 1} detail`}
              className={inputClass}
            />
            <RemoveButton onClick={() => setItems(items.filter((_, i) => i !== index))} label={`Remove entry ${index + 1}`} />
          </div>
        ))}
        <AddButton onClick={() => setItems([...items, { date: "", label: "", detail: "" }])} label="Add entry" />
      </Shell>
    </NodeViewWrapper>
  )
}

export function ComparisonView({ node, updateAttributes }: NodeViewProps) {
  const columns = (node.attrs.columns ?? []) as string[]
  const rows = (node.attrs.rows ?? []) as ComparisonRow[]

  const setColumns = (next: string[]) => {
    // Keep every row the same width as the columns, so the stored shape is
    // always valid: a row that does not line up is rejected by the validator.
    const normalised = rows.map((row) => ({
      ...row,
      values: next.map((_, index) => row.values[index] ?? ""),
    }))
    updateAttributes({ columns: next, rows: normalised })
  }

  return (
    <NodeViewWrapper>
      <Shell title={String(node.attrs.title ?? "")} onTitle={(title) => updateAttributes({ title })} hint="Comparison title">
        <div className="flex items-center gap-1.5">
          {columns.map((column, index) => (
            <input
              key={index}
              value={column}
              onChange={(event) => setColumns(columns.map((value, i) => (i === index ? event.target.value : value)))}
              placeholder={`Column ${index + 1}`}
              aria-label={`Column ${index + 1} name`}
              className={inputClass}
            />
          ))}
          <RemoveButton onClick={() => setColumns(columns.slice(0, -1))} label="Remove last column" />
          <AddButton onClick={() => setColumns([...columns, ""])} label="Add column" />
        </div>
        {rows.map((row, index) => (
          <div key={index} className="flex items-center gap-1.5">
            <input
              value={row.label}
              onChange={(event) =>
                updateAttributes({
                  rows: rows.map((item, i) => (i === index ? { ...item, label: event.target.value } : item)),
                })
              }
              placeholder="Criterion"
              aria-label={`Row ${index + 1} criterion`}
              className={inputClass}
            />
            {columns.map((_, cell) => (
              <input
                key={cell}
                value={row.values[cell] ?? ""}
                onChange={(event) =>
                  updateAttributes({
                    rows: rows.map((item, i) =>
                      i === index
                        ? { ...item, values: item.values.map((value, c) => (c === cell ? event.target.value : value)) }
                        : item,
                    ),
                  })
                }
                placeholder="—"
                aria-label={`Row ${index + 1} column ${cell + 1}`}
                className={inputClass}
              />
            ))}
            <RemoveButton
              onClick={() => updateAttributes({ rows: rows.filter((_, i) => i !== index) })}
              label={`Remove row ${index + 1}`}
            />
          </div>
        ))}
        <AddButton
          onClick={() =>
            updateAttributes({ rows: [...rows, { label: "", values: columns.map(() => "") }] })
          }
          label="Add row"
        />
      </Shell>
    </NodeViewWrapper>
  )
}

// ---------------------------------------------------------------------------
// The before/after slider (prompt 54 Part 2.4)
// ---------------------------------------------------------------------------

type CompareSide = "before" | "after"

/**
 * Two pictures, two labels, two credits.
 *
 * The pictures come from the media library through the same picker the image
 * block uses, so a writer cannot paste a hotlinked frame into a comparison. Alt
 * text and credit are required for BOTH sides by the server, and the fields are
 * labelled per side so a screen reader user knows which one they are editing.
 */
export function ImageCompareView({ node, updateAttributes }: NodeViewProps) {
  const [picking, setPicking] = useState<CompareSide | null>(null)

  const side = (which: CompareSide) => ({
    src: String(node.attrs[`${which}Src`] ?? ""),
    alt: String(node.attrs[`${which}Alt`] ?? ""),
    credit: String(node.attrs[`${which}Credit`] ?? ""),
    label: String(node.attrs[`${which}Label`] ?? (which === "before" ? "Before" : "After")),
  })

  const setSide = (which: CompareSide, patch: Record<string, string>) => {
    const next: Record<string, string> = {}
    for (const [key, value] of Object.entries(patch)) {
      next[`${which}${key[0].toUpperCase()}${key.slice(1)}`] = value
    }
    updateAttributes(next)
  }

  return (
    <NodeViewWrapper>
      <div className="my-4 rounded-xl border border-dashed border-border bg-muted/30 p-3">
        <input
          value={String(node.attrs.title ?? "")}
          onChange={(event) => updateAttributes({ title: event.target.value })}
          placeholder="Comparison title (optional)"
          aria-label="Comparison title"
          className={inputClass}
        />
        <div className="mt-2 grid gap-3 sm:grid-cols-2">
          {(["before", "after"] as CompareSide[]).map((which) => {
            const value = side(which)
            return (
              <div key={which} className="rounded-lg border border-border bg-background p-2">
                <div className="flex items-center gap-1.5">
                  <input
                    value={value.label}
                    onChange={(event) => setSide(which, { label: event.target.value })}
                    placeholder={which === "before" ? "TV" : "Blu-ray"}
                    aria-label={`${which} label`}
                    className={`${inputClass} w-24`}
                  />
                  <button
                    type="button"
                    onClick={() => setPicking(which)}
                    className="rounded border border-border px-2 py-1 text-xs font-medium hover:bg-muted"
                  >
                    {value.src ? "Change picture" : "Choose picture"}
                  </button>
                </div>
                {value.src ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={value.src} alt="" className="mt-2 h-20 w-full rounded object-cover" />
                ) : (
                  <p className="mt-2 text-xs text-muted-foreground">No picture yet.</p>
                )}
                <input
                  value={value.alt}
                  onChange={(event) => setSide(which, { alt: event.target.value })}
                  placeholder="Alt text (required)"
                  aria-label={`${which} alt text`}
                  className={`${inputClass} mt-2`}
                />
                <input
                  value={value.credit}
                  onChange={(event) => setSide(which, { credit: event.target.value })}
                  placeholder="Credit (required)"
                  aria-label={`${which} credit`}
                  className={`${inputClass} mt-1.5`}
                />
              </div>
            )
          })}
        </div>
        <p className="mt-2 text-[11px] text-muted-foreground">
          The reader drags the divider, or focuses it and uses the arrow keys.
        </p>
      </div>

      <LibraryPicker
        open={picking !== null}
        onClose={() => setPicking(null)}
        onPick={(asset) => {
          if (!picking) return
          const patch: Record<string, string> = { src: asset.url }
          if (asset.alt) patch.alt = asset.alt
          if (asset.credit) patch.credit = asset.credit
          if (asset.width) updateAttributes({ width: asset.width, height: asset.height ?? 675 })
          setSide(picking, patch)
          setPicking(null)
        }}
      />
    </NodeViewWrapper>
  )
}
