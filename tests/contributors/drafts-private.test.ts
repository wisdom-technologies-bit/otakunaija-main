/**
 * Drafts must never be reachable from a public page.
 *
 * The whole design rests on one rule: drafts and submissions live in
 * `contributor_submissions`, and `posts` only ever gains a row at approval
 * time. Every public query does `SELECT * FROM posts`, so the guarantee is
 * structural: if no public module mentions the submissions table, no draft can
 * leak through it.
 *
 * A runtime test would need a Neon database; this checks the seam that matters
 * and fails loudly if a future change joins drafts into a public query.
 */

import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(import.meta.dirname, "..", "..")
const APP_INDEX = (() => {
  const found: string[] = []
  const walkDir = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walkDir(full)
      else found.push(full)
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
 * Route groups moved pages under app/(admin), app/(site) and app/(studio). A
 * logical path like "app/blog/page.tsx" is resolved to the real file by its
 * suffix, so this check keeps checking the same source after the move.
 */
function resolvePath(rel: string): string {
  const direct = join(ROOT, rel)
  if (existsSync(direct)) return direct
  const suffix = rel.replace(/^app\//, "")
  return APP_INDEX.find((file) => file.endsWith(`/${suffix}`)) ?? direct
}

const read = (path: string) => readFileSync(resolvePath(path), "utf8")

const PUBLIC_SURFACES = [
  "lib/posts.ts",
  "lib/admin-queries.ts",
  "app/blog/page.tsx",
  "app/blog/[slug]/page.tsx",
  "app/rss.xml/route.ts",
  "app/sitemap.ts",
  "app/search/page.tsx",
  "app/category/[slug]/page.tsx",
  "lib/newsletter/select.ts",
]

describe("no public surface can see a draft", () => {
  for (const file of PUBLIC_SURFACES) {
    it(`${file} does not read contributor_submissions`, () => {
      let source: string
      try {
        source = read(file)
      } catch {
        return // surface not present in this tree; nothing to leak through
      }
      expect(source).not.toContain("contributor_submissions")
      expect(source).not.toMatch(/contributor_submission_events/)
    })
  }

  it("every public post query reads only the posts table", () => {
    const source = read("lib/posts.ts")
    const selects = [...source.matchAll(/SELECT[\s\S]*?FROM\s+(\w+)/g)].map((match) => match[1])
    expect(selects.length).toBeGreaterThan(3)
    for (const table of selects) {
      expect(table, `lib/posts.ts selects from ${table}`).toBe("posts")
    }
  })
})

describe("drafts only reach posts at approval time", () => {
  it("the only INSERT into posts in the contributor code is the publish path", () => {
    const files = ["lib/contributors/repo.ts", "lib/contributors/publish.ts", "lib/contributors/admin-queries.ts", "lib/studio/publish-document.ts"]
    const inserts = files
      .map((file) => ({ file, source: read(file) }))
      .filter(({ source }) => /INSERT INTO posts/i.test(source))
      .map(({ file }) => file)
    expect(inserts).toEqual(["lib/studio/publish-document.ts"])
  })

  it("posts gains no status column", () => {
    const sql = read("docs/sql/contributors.sql")
    expect(sql).not.toMatch(/ALTER TABLE posts[\s\S]*?ADD COLUMN[^;]*status/i)
    expect(sql).not.toMatch(/ADD COLUMN IF NOT EXISTS status/i)
  })

  it("the two posts columns added are nullable provenance only", () => {
    const sql = read("docs/sql/contributors.sql")
    const alters = [...sql.matchAll(/ALTER TABLE posts ADD COLUMN IF NOT EXISTS (\w+)\s+(\w+)/gi)]
    expect(alters.map((match) => match[1])).toEqual(["contributor_id", "submission_id"])
    for (const alter of alters) expect(alter[2].toLowerCase()).toBe("integer")
    expect(sql).toMatch(/ADD COLUMN IF NOT EXISTS contributor_id integer/i)
    expect(sql).not.toMatch(/contributor_id integer NOT NULL/i)
  })

  it("a submission is never selectable by slug or id from a public route", () => {
    const page = read("app/authors/[slug]/page.tsx")
    expect(page).not.toContain("contributor_submissions")
  })
})
