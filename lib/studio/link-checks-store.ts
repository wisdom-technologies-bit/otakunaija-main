/**
 * Reading and writing the cached link-check results for one article.
 *
 * The nightly cron (an owner job) writes `studio_link_checks`; the review screen
 * reads it. Nothing here makes a network request: the reader path must never
 * call an outside service at request time, and neither does the review screen
 * until an editor presses "Check now".
 *
 * A URL is compared by its NORMALISED form (tracking parameters removed), so a
 * link that only gained a `?utm_source=` since the check is still recognised.
 */
import { sql } from "@/lib/db"
import { stripTrackingParams } from "@/lib/studio/validate"
import type { LinkResult } from "@/lib/studio/link-check"

export type CachedLink = {
  url: string
  status: number
  ok: boolean
  checkedAt: string
}

export type LinkVerdict = {
  /** "never" when no URL has a cached row; "unverified" when only some do. */
  state: "all-ok" | "broken" | "unverified" | "never" | "none"
  checked: number
  total: number
  broken: { url: string; status: number; reason?: string }[]
  lastCheckedAt: string | null
}

function isMissingTable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "42P01"
}

/** The normalised key a URL is cached under. */
export function linkKey(url: string): string {
  return stripTrackingParams(url.trim())
}

/** Cached rows for exactly these URLs. Empty when the table is not installed. */
export async function cachedLinksFor(postId: number, urls: string[]): Promise<CachedLink[]> {
  const keys = [...new Set(urls.map(linkKey))].filter(Boolean).slice(0, 100)
  if (keys.length === 0) return []
  try {
    const rows = (await sql`
      SELECT url, status, ok, checked_at
        FROM studio_link_checks
       WHERE post_id = ${postId}
         AND url = ANY(${keys})
    `) as { url: string; status: number; ok: boolean; checked_at: string }[]
    return rows.map((row) => ({
      url: row.url,
      status: Number(row.status),
      ok: Boolean(row.ok),
      checkedAt: String(row.checked_at),
    }))
  } catch (error) {
    if (isMissingTable(error)) return []
    return []
  }
}

/** Replaces the rows for this article with the results just produced. */
export async function recordLinkResults(postId: number, results: LinkResult[]): Promise<boolean> {
  if (results.length === 0) return true
  try {
    for (const result of results) {
      await sql`
        INSERT INTO studio_link_checks (post_id, url, status, ok, checked_at)
        VALUES (${postId}, ${linkKey(result.href)}, ${result.status}, ${result.ok}, now())
        ON CONFLICT (post_id, url) DO UPDATE
          SET status = EXCLUDED.status, ok = EXCLUDED.ok, checked_at = EXCLUDED.checked_at
      `
    }
    return true
  } catch (error) {
    if (isMissingTable(error)) return false
    return false
  }
}

/**
 * The verdict shown on the review screen.
 *
 * `none` means the article has no outside links at all, which is not the same
 * as "never checked" and must not be reported as a problem.
 */
export function verdictFor(urls: string[], cached: CachedLink[]): LinkVerdict {
  if (urls.length === 0) {
    return { state: "none", checked: 0, total: 0, broken: [], lastCheckedAt: null }
  }
  const byKey = new Map(cached.map((row) => [row.url, row]))
  const broken: { url: string; status: number }[] = []
  let checked = 0
  let newest: string | null = null

  for (const url of urls) {
    const row = byKey.get(linkKey(url))
    if (!row) continue
    checked += 1
    if (!row.ok) broken.push({ url: row.url, status: row.status })
    if (!newest || row.checkedAt > newest) newest = row.checkedAt
  }

  const state: LinkVerdict["state"] =
    checked === 0 ? "never" : broken.length > 0 ? "broken" : checked < urls.length ? "unverified" : "all-ok"

  return { state, checked, total: urls.length, broken, lastCheckedAt: newest }
}
