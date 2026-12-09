/**
 * The 16-panel introduction manga supplied in the affiliate pack, sliced into
 * individual panels so each one is its own image element: the grid can reflow
 * on a phone, every panel gets its own alt text, and the browser never has to
 * paint a 1200px sheet of 16 frames on a small screen.
 *
 * The source is a Japanese manga, so the grid is laid out right to left
 * (direction: rtl) to keep the reading order the artist drew.
 */

const PANEL_COUNT = 16

const panels = Array.from({ length: PANEL_COUNT }, (_, i) => {
  const n = i + 1
  return {
    n,
    src: `/partners/anime-art-academy/panels/panel-${String(n).padStart(2, "0")}.webp`,
  }
})

export function MangaStrip() {
  return (
    <div>
      <div className="aaa-manga" role="group" aria-label="Anime Art Academy introduction manga, 16 panels">
        {panels.map(({ n, src }) => (
          <figure key={n}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={src}
              alt={`Panel ${n} of 16 from Anime Art Academy's introduction manga.`}
              width={262}
              height={212}
              loading={n <= 4 ? "eager" : "lazy"}
              decoding="async"
            />
            <figcaption aria-hidden="true">{String(n).padStart(2, "0")}</figcaption>
          </figure>
        ))}
      </div>
      <p className="aaa-footnote">
        This 16-panel introduction comic walks through how the course works. Read it right to left, top to
        bottom, the way it was drawn. Full size:{" "}
        <a href="/partners/anime-art-academy/introduction-manga.webp" rel="nofollow">
          the complete 16-panel sheet
        </a>
.
      </p>
    </div>
  )
}
