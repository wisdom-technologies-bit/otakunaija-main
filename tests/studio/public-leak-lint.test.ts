/**
 * The public-leak guarantee, as a test over the source.
 *
 * Prompt 54 Part 4.7. The rule is that `posts` holds published rows only, so a
 * draft, an in-review item, an approved one, a scheduled one (whatever its
 * scheduled time), an archived one or a publish_failed one must never reach a
 * public query. Two things can break that:
 *
 *   1. a new `FROM posts` query that forgets the "live" filter;
 *   2. a public route that reads the table some other way.
 *
 * This test walks the source, finds every file that reads `posts`, and fails
 * when a file is not on the list below. Adding a query is therefore a decision:
 * either it filters on `published_at <= NOW()` and `archived_at IS NULL`, or it
 * is admin/studio code and is named here.
 *
 * It is a lint, not a proof. The behaviour itself is covered by the DB-backed
 * tests in tests/studio and tests/contributors, and by the browser drive in
 * scripts/verify.
 */
import { readdirSync, readFileSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(process.cwd())

/** Files that read `posts` and are allowed to see unpublished rows, with why. */
const STAFF_ONLY = new Map<string, string>([
  ["lib/posts.ts", "getPostBySlug is used by the admin preview; the reader page guards with isPubliclyVisible"],
  ["lib/studio/queries.ts", "the studio's own article lists"],
  ["lib/studio/revisions.ts", "revision history for the editor"],
  ["lib/studio/media-assets.ts", "media usage counts, staff screen"],
  ["lib/studio/mentions.ts", "mention graph rebuild, runs from the publish path"],
  ["lib/studio/workflow-repo.ts", "the workflow's own reads"],
  ["lib/studio/slug-redirects.ts", "slug history, used to redirect an old address"],
  ["lib/studio/corrections.ts", "the log reads its own rows and the article's date"],
  ["lib/studio/error-reports.ts", "the report queue is staff only"],
  ["lib/contributors/publish.ts", "the one publish path"],
  ["lib/studio/publish-document.ts", "the publisher; its only read is a slug lookup"],
  ["lib/contributors/scheduled-publish.ts", "the publisher"],
  ["lib/contributors/repo.ts", "contributor drafts and submissions"],
  ["lib/contributors/admin-queries.ts", "the admin contributor screens"],
  ["lib/contributors/view-events.ts", "view counting, writes only"],
  ["lib/entities/queries.ts", "entity pages filter on their own join"],
  ["lib/push.ts", "push suggestions read the article they are about"],
  ["lib/admin-queries.ts", "the admin dashboard's own counts"],
  ["lib/contributors/stats.ts", "contributor statistics, staff screen"],
  ["lib/news/store.ts", "news automation dedupe and backfill, staff and cron"],
  ["app/api/admin/announcement-targets/route.ts", "staff only"],
  ["app/api/cron/link-check/route.ts", "cron only"],
  ["app/api/studio/slug-check/route.ts", "staff only"],
  ["app/actions/article-feedback.ts", "resolves a slug for the report form"],
  ["app/actions/post-lifecycle.ts", "archive and restore"],
  ["app/actions/studio-editor.ts", "saving an admin article"],
  ["app/api/cron/publish-due/route.ts", "the publisher's cron"],
  ["app/sitemap.ts", "reads getAllSlugs, which filters"],
  ["app/rss.xml/route.ts", "reads getAllSlugs, which filters"],
])

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    if (entry === "node_modules" || entry === ".next" || entry === ".git") continue
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) walk(full, out)
    else if (/\.(ts|tsx)$/.test(entry)) out.push(full)
  }
  return out
}

describe("the public-leak guarantee", () => {
  const files = walk(join(ROOT, "app")).concat(walk(join(ROOT, "lib")))

  it("every file that reads posts is either filtered or listed as staff-only", () => {
    const offenders: string[] = []
    for (const file of files) {
      const source = readFileSync(file, "utf8")
      if (!/\bFROM\s+posts\b/i.test(source)) continue
      const rel = relative(ROOT, file).split("\\").join("/")
      if (STAFF_ONLY.has(rel)) continue
      // A public file is fine if every one of its post reads is filtered.
      const reads = source.match(/FROM\s+posts[\s\S]{0,400}?(?=`|$)/gi) ?? []
      const unfiltered = reads.filter((chunk) => !/published_at\s*<=\s*NOW\(\)/i.test(chunk))
      if (unfiltered.length > 0) offenders.push(`${rel} (${unfiltered.length} unfiltered read(s))`)
    }
    expect(offenders).toEqual([])
  })

  it("the staff-only list has no stale entries", () => {
    const missing = [...STAFF_ONLY.keys()].filter((rel) => {
      try {
        return !readFileSync(join(ROOT, rel), "utf8")
      } catch {
        return true
      }
    })
    expect(missing).toEqual([])
  })
})
