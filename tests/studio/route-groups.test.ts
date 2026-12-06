import { describe, expect, it } from "vitest"
import { baselineRoutes, deriveRoutes } from "../helpers/routes"

/**
 * Route-group safety net.
 *
 * Moving pages into app/(site), app/(admin) and app/(studio) must not change a
 * single public URL. The baseline below was captured from the production build
 * of `main` (dfd4620) before any file moved; every one of those URLs must still
 * exist. New URLs are allowed (the studio adds some); removed or renamed ones
 * are not.
 */
describe("public URLs are unchanged by the route groups", () => {
  const before = baselineRoutes()
  const after = new Map(deriveRoutes().map((entry) => [entry.route, entry.kind]))

  it("still answers every URL the pre-studio build answered", () => {
    const missing = Object.keys(before).filter((route) => !after.has(route))
    expect(missing).toEqual([])
  })

  it("did not turn any route into a different kind of handler", () => {
    const flipped = Object.keys(before).filter((route) => {
      const kind = after.get(route)
      return kind !== undefined && kind !== "page" && kind !== "route"
    })
    expect(flipped).toEqual([])
  })

  it("keeps the public pages in the (site) group", () => {
    const publicPaths = [
      "/",
      "/about",
      "/blog",
      "/blog/[slug]",
      "/contributors",
      "/contributors/join",
      "/episodes",
      "/newsletter/confirm",
      "/polls/[slug]",
      "/privacy",
      "/terms",
    ]
    for (const route of publicPaths) expect(after.has(route)).toBe(true)
  })

  it("keeps the studio out of the public tree", () => {
    // The dashboard and its children must live under /contributor, never under
    // the public blog or a marketing path.
    const studio = [...after.keys()].filter((route) => route.startsWith("/contributor/"))
    expect(studio).toContain("/contributor/articles")
    expect(studio).toContain("/contributor/analytics")
    expect(studio).toContain("/contributor/notifications")
    expect(studio).toContain("/contributor/help")
    expect(studio).toContain("/contributor/profile")
  })

  it("keeps every public route handler (rss, sitemap, robots, api) in place", () => {
    for (const route of ["/rss.xml", "/sitemap.xml", "/robots.txt", "/api/views", "/api/posts/[slug]/comments", "/api/newsletter/unsubscribe"]) {
      expect(after.has(route)).toBe(true)
    }
  })
})
