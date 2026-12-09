import { beforeAll, describe, expect, it } from "vitest"
import { recordSlugChange, resolveSlugRedirect, listSlugRedirects } from "@/lib/studio/slug-redirects"
import { sql } from "@/lib/db"

/**
 * Slug redirects against the local Postgres.
 *
 * The behaviour that matters is the chain repair: renaming an article twice must
 * not leave the first link pointing at a slug that itself redirects.
 */
let postId = 0
const suffix = Date.now().toString(36)

describe("slug redirects", () => {
  beforeAll(async () => {
    // A real post id, because post_id is a foreign key.
    const rows = (await sql`SELECT id FROM posts ORDER BY id LIMIT 1`) as { id: number }[]
    postId = Number(rows[0]?.id ?? 1)
  })

  it("records a rename and resolves it", async () => {
    const from = `old-${suffix}`
    const to = `new-${suffix}`
    expect(await recordSlugChange(postId, from, to)).toBe(true)
    expect(await resolveSlugRedirect(from)).toMatchObject({ toSlug: to })
  })

  it("returns null for a slug that never moved", async () => {
    expect(await resolveSlugRedirect(`never-${suffix}`)).toBeNull()
  })

  it("ignores a rename to the same slug", async () => {
    expect(await recordSlugChange(postId, `same-${suffix}`, `same-${suffix}`)).toBe(false)
  })

  it("repairs chains: a -> b then b -> c leaves a -> c", async () => {
    const a = `a-${suffix}`
    const b = `b-${suffix}`
    const c = `c-${suffix}`
    await recordSlugChange(postId, a, b)
    await recordSlugChange(postId, b, c)
    expect((await resolveSlugRedirect(a))?.toSlug).toBe(c)
    expect((await resolveSlugRedirect(b))?.toSlug).toBe(c)
  })

  it("lists what it recorded", async () => {
    const rows = await listSlugRedirects(50)
    expect(rows?.some((row) => row.fromSlug === `a-${suffix}`)).toBe(true)
  })
})
