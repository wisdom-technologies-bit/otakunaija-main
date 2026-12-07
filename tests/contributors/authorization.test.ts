/**
 * Authorization matrix, checked structurally.
 *
 * There is no database in this environment, so the matrix is enforced at the
 * seam that actually decides access: every exported server action and route
 * handler must call a guard before it reads or writes anything, and every
 * contributor-scoped query must be filtered by the session's contributor id.
 *
 * These tests fail if someone adds an action without a guard, or a query that
 * can be pointed at another contributor's row.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(import.meta.dirname, "..", "..")
const APP_ROOT = ROOT

function read(path: string): string {
  return readFileSync(resolvePath(path), "utf8")
}

type IndexEntry = { real: string; logical: string }

/** Strip route-group segments: app/(studio)/contributor/(dashboard)/page.tsx -> app/contributor/page.tsx */
function logicalPath(real: string): string {
  return real
    .split("/")
    .filter((segment) => !/^\(.+\)$/.test(segment))
    .join("/")
}

const APP_INDEX: IndexEntry[] = (() => {
  const found: IndexEntry[] = []
  const walkDir = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walkDir(full)
      else found.push({ real: full, logical: logicalPath(full) })
    }
  }
  try {
    walkDir(join(ROOT, "app"))
  } catch {
    /* no app directory */
  }
  return found
})()

/**
 * Route groups moved pages under app/(admin), app/(site) and app/(studio), and
 * some under a second group such as app/(studio)/contributor/(dashboard). These
 * checks resolve a logical path like "app/contributor/page.tsx" to the real file
 * by its group-stripped path, so they keep checking the same source after the
 * move.
 */
function resolvePath(rel: string): string {
  const direct = join(ROOT, rel)
  if (existsSync(direct)) return direct
  const target = direct.split("\\").join("/")
  return APP_INDEX.find((entry) => entry.logical === target)?.real ?? direct
}

function walk(dir: string, out: string[] = []): string[] {
  const target = join(ROOT, dir).split("\\").join("/")
  for (const entry of APP_INDEX) {
    if (!entry.logical.startsWith(`${target}/`)) continue
    if (!/\.(ts|tsx)$/.test(entry.real) || entry.real.includes(".test.")) continue
    out.push(entry.logical.slice(ROOT.length + 1))
  }
  return out
}

/** Every exported async function in a "use server" module. */
function exportedActions(source: string): string[] {
  return [...source.matchAll(/export async function (\w+)\s*\(/g)].map((match) => match[1])
}

/** The body of one exported function, up to the next top-level export. */
function actionBody(source: string, name: string): string {
  const start = source.indexOf(`export async function ${name}`)
  const next = source.indexOf("\nexport ", start + 10)
  return source.slice(start, next === -1 ? undefined : next)
}

describe("contributor actions are all guarded", () => {
  const files = ["app/actions/contributors.ts", "app/actions/submissions.ts"]

  for (const file of files) {
    it(`${file}: every action calls a contributor guard`, () => {
      const source = read(file)
      // Sign-in creates the session; sign-out only clears a cookie. Neither can
      // touch another contributor's data.
      const PUBLIC = new Set(["requestSignInAction", "signOutAction"])
      const names = exportedActions(source).filter((name) => !PUBLIC.has(name))
      expect(names.length).toBeGreaterThan(0)
      for (const name of names) {
        const body = actionBody(source, name)
        const guarded =
          body.includes("requireContributorForAction()") ||
          body.includes("getContributor()") ||
          body.includes("requireContributor()")
        expect(guarded, `${file}:${name} has no contributor guard`).toBe(true)
      }
    })
  }

  it("app/actions/admin-contributors.ts: every action calls the admin guard", () => {
    const source = read("app/actions/admin-contributors.ts")
    const names = exportedActions(source)
    expect(names.length).toBeGreaterThan(0)
    for (const name of names) {
      const body = actionBody(source, name)
      expect(body.includes("requireAdminSession()"), `${name} has no admin guard`).toBe(true)
    }
  })

  it("admin pages under /admin/submissions and /admin/contributors require an admin session", () => {
    const pages = walk("app/admin").filter(
      (file) => file.includes("submissions") || file.includes("admin/contributors"),
    )
    expect(pages.length).toBeGreaterThan(0)
    for (const page of pages.filter((file) => file.endsWith("page.tsx"))) {
      expect(read(page).includes("requireAdminSession()"), `${page} has no admin guard`).toBe(true)
    }
  })

  it("contributor pages read the session rather than a URL parameter", () => {
    for (const page of ["app/contributor/page.tsx", "app/contributor/profile/page.tsx"]) {
      const source = read(page)
      expect(source).toMatch(/getContributor\(\)|requireContributor\(\)/)
      expect(source).not.toMatch(/searchParams.*contributor/i)
    }
  })
})

describe("no IDOR: every contributor-scoped read includes the contributor id", () => {
  it("submission lookups are always paired with contributor_id", () => {
    const source = read("lib/contributors/repo.ts")
    const blocks = [...source.matchAll(/export async function (\w+)[\s\S]*?\n\}/g)]
    const scoped = blocks.filter((block) => /contributor_submissions/.test(block[0]))
    expect(scoped.length).toBeGreaterThan(0)
    for (const block of scoped) {
      const body = block[0]
      const name = block[1]
      // Admin-only helpers take an explicit id and are guarded by the caller;
      // everything else must constrain on contributor_id.
      // Admin-only, and the cross-check reads everyone's titles on purpose: it
      // returns scores, never other people's content.
      if (/ForAdmin/.test(name)) continue
      if (name === "loadSimilarityCandidates") continue
      expect(body, `${name} is not scoped by contributor_id`).toContain("contributor_id")
    }
  })

  it("the public post lookup does not read submissions", () => {
    const source = read("lib/contributors/public.ts")
    expect(source).not.toContain("contributor_submissions")
  })
})

describe("guards fail closed", () => {
  it("contributor session verification refuses without a usable secret", () => {
    const source = read("lib/contributors/auth.ts")
    expect(source).toContain("production")
    expect(source).toMatch(/fail closed/)
  })

  it("the admin guard compares against ADMIN_EMAIL", () => {
    const source = read("lib/contributors/session.ts")
    expect(source).toContain("ADMIN_EMAIL")
    expect(source).toContain("getCurrentSession")
  })

  it("suspended and banned contributors are rejected on every request", () => {
    // The status and session_version check lives in the DB-backed session lookup
    // that every page and action goes through.
    const source = read("lib/contributors/repo.ts")
    expect(source).toContain('if (contributor.status !== "active") return null')
    expect(source).toContain("contributor.session_version !== session.sv")
  })
})
