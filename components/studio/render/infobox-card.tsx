import type { ReactNode } from "react"

/**
 * The infobox, in the two shapes the reader layout needs (prompt 54 Part 2.1).
 *
 * On a desktop it lives in the sticky right rail; below 1024px it is a
 * collapsible card at the top of the body, because a rail on a phone is just a
 * box that pushes the article down. Same data, same markup, one component: the
 * page decides which container renders it.
 */
export type InfoboxData = { title: string; rows: { label: string; value: string }[] }

export function InfoboxCard({
  boxes,
  collapsible = false,
}: {
  boxes: InfoboxData[]
  collapsible?: boolean
}) {
  if (boxes.length === 0) return null

  const body = (box: InfoboxData, index: number): ReactNode => (
    <dl key={index} className="divide-y divide-border/60 text-sm">
      {box.rows.map((row, rowIndex) => (
        <div key={rowIndex} className="grid grid-cols-[minmax(0,40%)_1fr] gap-3 py-1.5">
          <dt className="text-muted-foreground">{row.label}</dt>
          <dd className="min-w-0 break-words">{row.value}</dd>
        </div>
      ))}
    </dl>
  )

  return (
    <div className="space-y-3">
      {boxes.map((box, index) =>
        collapsible ? (
          <details
            key={index}
            open={index === 0}
            className="rounded-xl border border-border bg-card/60 px-4 py-3 print:hidden"
          >
            <summary className="cursor-pointer text-sm font-semibold">
              {box.title || "Key facts"}
              <span className="ml-1 text-xs font-normal text-muted-foreground">· {box.rows.length} facts</span>
            </summary>
            <div className="mt-2">{body(box, index)}</div>
          </details>
        ) : (
          <aside
            key={index}
            aria-label={box.title || "Key facts"}
            className="rounded-xl border border-border bg-card/60 px-4 py-3 print:break-inside-avoid"
          >
            {box.title ? <p className="mb-2 text-sm font-semibold">{box.title}</p> : null}
            {body(box, index)}
          </aside>
        ),
      )}
    </div>
  )
}
