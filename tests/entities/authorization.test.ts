import { afterAll, describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { createEntity, searchEntities } from "@/lib/entities/queries"
import { sql } from "@/lib/db"

/**
 * Part 2 authorization.
 *
 * The route guards are asserted from the source (the repo's existing pattern for
 * server components, which cannot be invoked in a unit test), and the one
 * behaviour that is a real IDOR risk is asserted against the database: a
 * contributor's pending suggestion must not appear in anyone else's search.
 */
const created: number[] = []

describe("entity routes are guarded", () => {
  it("the admin entity screens require an admin session", () => {
    for (const file of [
      "app/(admin)/admin/entities/page.tsx",
      "app/(admin)/admin/entities/new/page.tsx",
      "app/(admin)/admin/entities/[id]/page.tsx",
    ]) {
      const source = readFileSync(file, "utf8")
      expect(source, file).toContain("requireAdminSession")
    }
  })

  it("the entity actions check the right session", () => {
    const source = readFileSync("app/actions/entities.ts", "utf8")
    // Every admin action re-checks; the contributor action checks the contributor.
    const adminCalls = source.match(/requireAdminSession\(\)/g)?.length ?? 0
    expect(adminCalls).toBeGreaterThanOrEqual(8)
    expect(source).toContain("requireContributorForAction")
    // The contributor action must not be gated on the admin session only.
    expect(source).toMatch(/suggestEntityAction[\s\S]{0,400}requireContributorForAction/)
  })

  it("the public entity page is server-rendered and never imports the AniList client", () => {
    const source = readFileSync("app/(site)/topics/[type]/[slug]/page.tsx", "utf8")
    expect(source).not.toMatch(/anilist/i)
    expect(source).not.toContain("safeFetch")
    // Merged entities redirect, hidden ones 404.
    expect(source).toContain("permanentRedirect")
    expect(source).toContain("notFound")
  })

  it("a pending suggestion is visible only to the contributor who made it", async () => {
    const mine = await createEntity(
      { type: "anime", name: `Private Suggestion ${Date.now()}`, status: "pending", createdByType: "contributor", createdBy: "424242" },
      "test",
    )
    expect(mine).not.toBeNull()
    if (!mine) return
    created.push(mine.id)

    const asOwner = await searchEntities(mine.name, { contributorId: 424242 })
    const asStranger = await searchEntities(mine.name, { contributorId: 999999 })
    const anonymous = await searchEntities(mine.name)

    expect(asOwner.some((row) => row.id === mine.id)).toBe(true)
    expect(asStranger.some((row) => row.id === mine.id)).toBe(false)
    expect(anonymous.some((row) => row.id === mine.id)).toBe(false)
  })
})

afterAll(async () => {
  for (const id of created) await sql`DELETE FROM entities WHERE id = ${id}`
})
