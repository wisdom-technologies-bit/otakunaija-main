/**
 * Speculation Rules (prompt 54 Part 2.8).
 *
 * PREFETCH only. Prerender is deliberately off: a prerendered page runs its
 * scripts, which would fire the view counter and request the ad slots for an
 * article the reader never opened. That inflates the numbers contributors are
 * paid from and costs the reader bandwidth for nothing. Prefetch warms the
 * document without executing it.
 *
 * Excluded: the admin and contributor areas, the API, anything with a query
 * string (those are searches and filters, not articles), and anything with a
 * side effect (nothing under /blog has one, but the pattern list keeps that
 * true if a route is added later).
 *
 * `eagerness: "moderate"` means the browser prefetches on hover/pointerdown
 * with its own heuristics, and a metered connection can opt out.
 */
export const PREFETCH_EXCLUSIONS = [
  "/admin",
  "/admin/*",
  "/contributor",
  "/contributor/*",
  "/api/*",
  "/studio/*",
] as const

export function speculationRulesJson(): string {
  return JSON.stringify({
    prefetch: [
      {
        source: "document",
        where: {
          and: [
            { href_matches: "/blog/*" },
            { not: { href_matches: "/*\\?*" } },
            ...PREFETCH_EXCLUSIONS.map((pattern) => ({ not: { href_matches: pattern } })),
          ],
        },
        eagerness: "moderate",
      },
    ],
  })
}
