import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { addManualRedirect, deleteSlugRedirect, listRedirectRows } from "@/lib/studio/slug-redirects"
import { sql } from "@/lib/db"

/**
 * Prompt 53, 1.2: adding a redirect by hand.
 *
 * These run against the local Postgres. What matters is the refusal rules: a
 * loop, a chain and a target that does not exist are all refused, and a
 * redirect that a live post now shadows is flagged rather than hidden.
 */
let postA = { id: 0, slug: "" }
let postB = { id: 0, slug: "" }
const suffix = Date.now().toString(36)

describe("adding a redirect by hand", () => {
  beforeAll(async () => {
    const rows = (await sql`SELECT id, slug FROM posts ORDER BY id LIMIT 2`) as { id: number; slug: string }[]
    if (rows[0]) postA = { id: Number(rows[0].id), slug: String(rows[0].slug) }
    if (rows[1]) postB = { id: Number(rows[1].id), slug: String(rows[1].slug) }
    // A previous run leaves a redirect FROM a live slug (the shadow case), which
    // would make the chain check refuse the first test on the next run.
    await sql`DELETE FROM studio_slug_redirects WHERE from_slug = ${postA.slug}`
  })

  afterAll(async () => {
    await sql`DELETE FROM studio_slug_redirects WHERE from_slug = ${postA.slug}`
    await sql`DELETE FROM studio_slug_redirects WHERE from_slug LIKE ${`%-${suffix}`}`
  })

  it("adds a redirect to a real post", async () => {
    const result = await addManualRedirect({ fromSlug: `manual-${suffix}`, postId: postA.id })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.toSlug).toBe(postA.slug)
    expect((await resolve(`manual-${suffix}`))?.toSlug).toBe(postA.slug)
  })

  it("refuses a target that does not exist", async () => {
    const result = await addManualRedirect({ fromSlug: `ghost-${suffix}`, toSlug: `nobody-${suffix}` })
    expect(result.ok).toBe(false)
  })

  it("refuses a redirect that points at itself", async () => {
    const result = await addManualRedirect({ fromSlug: postA.slug, postId: postA.id })
    expect(result.ok).toBe(false)
  })

  it("refuses a chain", async () => {
    // manual-<suffix> already points at postA; pointing a new one at it would chain.
    const result = await addManualRedirect({ fromSlug: `chain-${suffix}`, toSlug: `manual-${suffix}` })
    expect(result.ok).toBe(false)
  })

  it("refuses a loop", async () => {
    // If X -> postA and we then make postA.slug -> X, walking from X returns to it.
    await addManualRedirect({ fromSlug: `loop-a-${suffix}`, postId: postB.id })
    const result = await addManualRedirect({ fromSlug: postB.slug, toSlug: `loop-a-${suffix}` })
    expect(result.ok).toBe(false)
  })

  it("flags a redirect that a live post shadows", async () => {
    // A published post already lives at postA.slug, so a redirect FROM it can
    // never fire. It is allowed, and listed as shadowed.
    await sql`
      INSERT INTO studio_slug_redirects (from_slug, to_slug, post_id)
      VALUES (${postA.slug}, ${postB.slug}, ${postB.id})
      ON CONFLICT (from_slug) DO NOTHING
    `
    const rows = await listRedirectRows({ query: postA.slug })
    expect(rows?.find((row) => row.fromSlug === postA.slug)?.shadowsLivePost).toBe(true)
  })

  it("deletes a redirect", async () => {
    expect(await deleteSlugRedirect(`manual-${suffix}`)).toBe(true)
    expect(await resolve(`manual-${suffix}`)).toBeNull()
  })
})

async function resolve(from: string) {
  const rows = (await sql`
    SELECT to_slug FROM studio_slug_redirects WHERE from_slug = ${from} LIMIT 1
  `) as { to_slug: string }[]
  return rows[0] ? { toSlug: rows[0].to_slug } : null
}
