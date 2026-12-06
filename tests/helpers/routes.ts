import fs from "node:fs"
import path from "node:path"

const APP_DIR = path.resolve(__dirname, "../../app")

const PAGE_FILES = new Set(["page.tsx", "page.ts", "page.jsx", "page.js"])
const ROUTE_FILES = new Set(["route.ts", "route.tsx", "route.js"])

export type DerivedRoute = { route: string; kind: "page" | "route" }

function segmentsFor(dir: string): string[] {
  const relative = path.relative(APP_DIR, dir)
  if (!relative) return []
  return relative
    .split(path.sep)
    .filter(Boolean)
    // Route groups: (site), (studio), (admin), (dashboard) — never part of a URL.
    .filter((segment) => !(segment.startsWith("(") && segment.endsWith(")")))
}

/**
 * Every URL the app can answer, derived from the file tree exactly the way Next
 * does it: route groups are transparent, [param] stays a param, and the special
 * app/sitemap.ts, app/robots.ts and app/*.xml/route.ts files map to their URL.
 */
export function deriveRoutes(): DerivedRoute[] {
  const out: DerivedRoute[] = []

  const walk = (dir: string) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        walk(full)
        continue
      }
      const segments = segmentsFor(dir)
      if (PAGE_FILES.has(entry.name)) {
        out.push({ route: `/${segments.join("/")}`.replace(/\/$/, "") || "/", kind: "page" })
      } else if (ROUTE_FILES.has(entry.name)) {
        out.push({ route: `/${segments.join("/")}`.replace(/\/$/, "") || "/", kind: "route" })
      } else if (entry.name === "not-found.tsx" && segments.length === 0) {
        out.push({ route: "/_not-found", kind: "page" })
      } else if (entry.name === "sitemap.ts" && segments.length === 0) {
        out.push({ route: "/sitemap.xml", kind: "route" })
      } else if (entry.name === "robots.ts" && segments.length === 0) {
        out.push({ route: "/robots.txt", kind: "route" })
      }
    }
  }

  walk(APP_DIR)
  return out.sort((a, b) => a.route.localeCompare(b.route))
}

export function baselineRoutes(): Record<string, "static" | "dynamic"> {
  return JSON.parse(fs.readFileSync(path.resolve(__dirname, "../baseline/routes-before.json"), "utf8"))
}
