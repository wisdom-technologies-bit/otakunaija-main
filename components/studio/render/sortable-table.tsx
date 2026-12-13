"use client"

import { useEffect, useRef } from "react"
import type { ReactNode } from "react"

/**
 * A sortable table (prompt 54 Part 2.4), as progressive enhancement.
 *
 * The table itself is rendered by the SERVER and passed in as children, so
 * without JavaScript the reader gets a plain, scrollable table with all its
 * content, links and mentions intact. After mount this component:
 *
 *   - reads the header row out of the DOM,
 *   - adds a real <button> to each header cell ("Sort by ..."),
 *   - reorders the existing <tr> elements by moving them, so no cell is
 *     re-rendered and no server content is lost.
 *
 * That is why it does not take the rows as data: rich cell content (a mention
 * link, a citation) would have to be serialised to sort it, and a DOM move is
 * both simpler and exact.
 *
 * Sorting is by the cell's own text, numbers when both values parse as numbers,
 * otherwise a locale-aware string compare. The first column stays in place as a
 * row label (`sticky first column` is CSS) and is sortable too.
 */
export function SortableTable({ children, label }: { children: ReactNode; label: string }) {
  const wrapRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    const wrap = wrapRef.current
    const table = wrap?.querySelector("table")
    if (!table) return
    const head = table.tHead
    const body = table.tBodies[0]
    if (!head || !body) return

    const headerCells = Array.from(head.rows[0]?.cells ?? [])
    const cleanups: (() => void)[] = []

    headerCells.forEach((cell, column) => {
      if (cell.querySelector("[data-sort-button]")) return
      const name = (cell.textContent ?? "").trim() || `column ${column + 1}`
      const button = document.createElement("button")
      button.type = "button"
      button.dataset.sortButton = ""
      button.className = "ml-1 inline-flex items-center rounded p-0.5 text-[10px] text-muted-foreground hover:text-foreground focus-visible:outline focus-visible:outline-2"
      button.setAttribute("aria-label", `Sort by ${name}`)
      button.textContent = "↕"
      let ascending = true
      const onClick = () => {
        const rows = Array.from(body.rows)
        const key = (row: HTMLTableRowElement) => (row.cells[column]?.textContent ?? "").trim()
        const allNumeric = rows.every((row) => {
          const value = key(row).replace(/[,\s%]/g, "")
          return value !== "" && !Number.isNaN(Number(value))
        })
        rows.sort((a, b) => {
          const left = key(a)
          const right = key(b)
          if (allNumeric) {
            const delta = Number(left.replace(/[,\s%]/g, "")) - Number(right.replace(/[,\s%]/g, ""))
            return ascending ? delta : -delta
          }
          const delta = left.localeCompare(right, undefined, { numeric: true, sensitivity: "base" })
          return ascending ? delta : -delta
        })
        for (const row of rows) body.appendChild(row)
        button.textContent = ascending ? "↑" : "↓"
        button.setAttribute("aria-label", `Sorted by ${name}, ${ascending ? "ascending" : "descending"}. Click to reverse.`)
        ascending = !ascending
      }
      button.addEventListener("click", onClick)
      cell.appendChild(button)
      cleanups.push(() => {
        button.removeEventListener("click", onClick)
        button.remove()
      })
    })

    return () => {
      for (const cleanup of cleanups) cleanup()
    }
  }, [])

  return (
    <div
      ref={wrapRef}
      className="my-6 overflow-x-auto rounded-xl border border-border"
      role="region"
      aria-label={label}
      tabIndex={0}
    >
      {children}
    </div>
  )
}
