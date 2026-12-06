/**
 * 30-day views chart: inline SVG, no chart library, zero client JavaScript.
 *
 * Both series are drawn (qualified solid, raw dashed). Each point carries a
 * <title> so a hover or a long press shows the number, and the same data is
 * available as a real table for screen readers and for anyone who taps
 * "Show the numbers".
 */
export function ViewsChart({
  series,
  days = 30,
}: {
  series: { day: string; raw: number; qualified: number }[]
  days?: number
}) {
  const points = series.slice(-days)
  const width = 720
  const height = 180
  const padX = 8
  const padY = 12
  const max = Math.max(1, ...points.map((p) => Math.max(p.raw, p.qualified)))
  const stepX = points.length > 1 ? (width - padX * 2) / (points.length - 1) : 0
  const y = (value: number) => height - padY - (value / max) * (height - padY * 2)
  const x = (index: number) => padX + index * stepX

  const line = (key: "raw" | "qualified") =>
    points.map((point, index) => `${index === 0 ? "M" : "L"}${x(index).toFixed(1)},${y(point[key]).toFixed(1)}`).join(" ")

  const area = `${line("qualified")} L${x(points.length - 1).toFixed(1)},${height - padY} L${padX},${height - padY} Z`
  const totalQualified = points.reduce((sum, point) => sum + point.qualified, 0)
  const totalRaw = points.reduce((sum, point) => sum + point.raw, 0)
  const label = `Views over the last ${points.length} days: ${totalQualified.toLocaleString()} verified unique views out of ${totalRaw.toLocaleString()} recorded visits`

  return (
    <figure className="studio-card p-4">
      <figcaption className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="font-display text-sm font-semibold">Views, last {points.length} days</h2>
          <p className="text-xs text-muted-foreground">{label}</p>
        </div>
        <ul className="flex items-center gap-3 text-[11px] text-muted-foreground">
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded bg-primary" aria-hidden="true" /> Verified
          </li>
          <li className="flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded border-t border-dashed border-muted-foreground" aria-hidden="true" /> All visits
          </li>
        </ul>
      </figcaption>

      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={label}
        className="h-40 w-full"
        preserveAspectRatio="none"
      >
        <defs>
          <linearGradient id="studio-views-fill" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary)" stopOpacity="0.35" />
            <stop offset="100%" stopColor="var(--primary)" stopOpacity="0.02" />
          </linearGradient>
        </defs>

        {[0.25, 0.5, 0.75, 1].map((fraction) => (
          <line
            key={fraction}
            x1={padX}
            x2={width - padX}
            y1={y(max * fraction)}
            y2={y(max * fraction)}
            stroke="var(--border)"
            strokeWidth="1"
          />
        ))}

        {points.length > 0 && <path d={area} fill="url(#studio-views-fill)" />}
        {points.length > 1 && (
          <path d={line("raw")} fill="none" stroke="var(--muted-foreground)" strokeWidth="1.25" strokeDasharray="4 4" />
        )}
        {points.length > 1 && (
          <path d={line("qualified")} fill="none" stroke="var(--primary)" strokeWidth="2" strokeLinejoin="round" />
        )}

        {points.map((point, index) => (
          <g key={point.day}>
            <circle cx={x(index)} cy={y(point.qualified)} r={index === points.length - 1 ? 3 : 2} fill="var(--primary)">
              <title>{`${point.day}: ${point.qualified} verified of ${point.raw} visits`}</title>
            </circle>
            {/* A generous invisible target so a tap on a phone hits the point. */}
            <circle cx={x(index)} cy={y(point.qualified)} r={8} fill="transparent">
              <title>{`${point.day}: ${point.qualified} verified of ${point.raw} visits`}</title>
            </circle>
          </g>
        ))}
      </svg>

      <details className="mt-2 text-xs">
        <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Show the numbers</summary>
        <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-border">
          <table className="w-full text-left">
            <caption className="sr-only">{label}</caption>
            <thead className="sticky top-0 bg-card">
              <tr>
                <th scope="col" className="px-2 py-1.5 font-semibold">Day</th>
                <th scope="col" className="px-2 py-1.5 text-right font-semibold">Verified</th>
                <th scope="col" className="px-2 py-1.5 text-right font-semibold">All visits</th>
              </tr>
            </thead>
            <tbody>
              {points.map((point) => (
                <tr key={point.day} className="border-t border-border">
                  <th scope="row" className="px-2 py-1 font-normal text-muted-foreground">
                    {point.day}
                  </th>
                  <td className="px-2 py-1 text-right tabular-nums">{point.qualified}</td>
                  <td className="px-2 py-1 text-right tabular-nums text-muted-foreground">{point.raw}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  )
}
