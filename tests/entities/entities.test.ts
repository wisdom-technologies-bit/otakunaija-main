import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"
import {
  articlesForEntity,
  createEntity,
  deleteEntity,
  entitiesAvailable,
  getEntityById,
  listEntities,
  mentionedEntities,
  mergeEntities,
  relatedEntities,
  rewriteMentions,
  searchEntities,
  sitemapEntities,
  updateEntity,
  pendingSuggestionsToday,
} from "@/lib/entities/queries"
import { approveSuggestion, rejectSuggestion, suggestEntity } from "@/lib/entities/suggestions"
import { importFromAniList } from "@/lib/entities/import"

/**
 * Part 2 against the local Postgres: the graph, the merge, the suggestions and
 * the duplicate guard. These are the behaviours that decide whether an entity
 * page tells the truth, so they are tested rather than eyeballed.
 */
const suffix = Date.now().toString(36)
const created: number[] = []
let postId = 0

describe("the entity database", () => {
  beforeAll(async () => {
    expect(await entitiesAvailable()).toBe(true)
    const rows = (await sql`SELECT id FROM posts WHERE published_at IS NOT NULL ORDER BY id LIMIT 1`) as { id: number }[]
    postId = Number(rows[0]?.id ?? 1)
  })

  afterAll(async () => {
    for (const id of created) {
      await sql`DELETE FROM entity_mentions WHERE entity_id = ${id}`
      await sql`DELETE FROM entities WHERE id = ${id}`
    }
  })

  it("creates an entity with a slug and finds it by alias", async () => {
    const entity = await createEntity(
      { type: "anime", name: `Test Anime ${suffix}`, aliases: [`Alias ${suffix}`], summary: "A test." },
      "test",
    )
    expect(entity).not.toBeNull()
    created.push(entity!.id)
    expect(entity!.slug).toBe(`test-anime-${suffix}`.toLowerCase())

    const found = await searchEntities(`Alias ${suffix}`)
    expect(found.some((row) => row.id === entity!.id)).toBe(true)
  })

  it("keeps one slug per type", async () => {
    const first = await createEntity({ type: "anime", name: `Dup ${suffix}` }, "test")
    const second = await createEntity({ type: "anime", name: `Dup ${suffix}` }, "test")
    created.push(first!.id, second!.id)
    expect(second!.slug).not.toBe(first!.slug)
    expect(second!.slug.startsWith(first!.slug)).toBe(true)
  })

  it("rewrites mentions, replacing the old set", async () => {
    const a = await createEntity({ type: "anime", name: `Mention A ${suffix}` }, "test")
    const b = await createEntity({ type: "anime", name: `Mention B ${suffix}` }, "test")
    created.push(a!.id, b!.id)

    await rewriteMentions("post", postId, [
      { entityId: a!.id, count: 2, firstPosition: 0 },
      { entityId: b!.id, count: 1, firstPosition: 40 },
    ])
    let mentioned = await mentionedEntities("post", postId)
    expect(mentioned.map((row) => row.id)).toEqual([a!.id, b!.id])

    // Second save drops B: the row must go, not linger.
    await rewriteMentions("post", postId, [{ entityId: a!.id, count: 1, firstPosition: 0 }])
    mentioned = await mentionedEntities("post", postId)
    expect(mentioned.map((row) => row.id)).toEqual([a!.id])
  })

  it("lists the article on the entity page and drops it on unpublish", async () => {
    const entity = await createEntity({ type: "anime", name: `Paged ${suffix}` }, "test")
    created.push(entity!.id)
    await rewriteMentions("post", postId, [{ entityId: entity!.id, count: 1, firstPosition: 0 }])

    const before = await articlesForEntity(entity!.id)
    expect(before.total).toBeGreaterThan(0)

    // Unpublish = remove the mentions, which is what the save path does.
    await rewriteMentions("post", postId, [])
    const after = await articlesForEntity(entity!.id)
    expect(after.total).toBe(0)
  })

  it("merges: mentions move, the loser 301s to the survivor", async () => {
    const survivor = await createEntity({ type: "anime", name: `Survivor ${suffix}` }, "test")
    const loser = await createEntity({ type: "anime", name: `Loser ${suffix}` }, "test")
    created.push(survivor!.id, loser!.id)

    await rewriteMentions("post", postId, [
      { entityId: survivor!.id, count: 1, firstPosition: 0 },
      { entityId: loser!.id, count: 3, firstPosition: 10 },
    ])

    const result = await mergeEntities(loser!.id, survivor!.id, "test")
    expect(result.ok).toBe(true)

    const merged = await getEntityById(loser!.id)
    expect(merged?.status).toBe("merged")
    expect(merged?.mergedIntoId).toBe(survivor!.id)

    const mentions = await mentionedEntities("post", postId)
    const survivorRow = mentions.find((row) => row.id === survivor!.id)
    expect(survivorRow?.count).toBe(4)
    expect(mentions.some((row) => row.id === loser!.id)).toBe(false)
  })

  it("refuses to delete an entity articles still mention", async () => {
    const entity = await createEntity({ type: "anime", name: `Referenced ${suffix}` }, "test")
    created.push(entity!.id)
    await rewriteMentions("post", postId, [{ entityId: entity!.id, count: 1, firstPosition: 0 }])
    const refused = await deleteEntity(entity!.id, "test")
    expect(refused.ok).toBe(false)
    await rewriteMentions("post", postId, [])
    expect((await deleteEntity(entity!.id, "test")).ok).toBe(true)
  })

  it("ranks related entities by co-mention", async () => {
    const [a, b, c] = await Promise.all([
      createEntity({ type: "anime", name: `Rel A ${suffix}` }, "test"),
      createEntity({ type: "anime", name: `Rel B ${suffix}` }, "test"),
      createEntity({ type: "person", name: `Rel C ${suffix}` }, "test"),
    ])
    created.push(a!.id, b!.id, c!.id)
    await rewriteMentions("post", postId, [
      { entityId: a!.id, count: 1, firstPosition: 0 },
      { entityId: b!.id, count: 1, firstPosition: 5 },
      { entityId: c!.id, count: 1, firstPosition: 9 },
    ])
    const related = await relatedEntities(a!.id, 8)
    expect(related.map((row) => row.id).sort()).toEqual([b!.id, c!.id].sort())
    await rewriteMentions("post", postId, [])
  })

  it("only lists non-thin active entities in the sitemap", async () => {
    const thin = await createEntity({ type: "anime", name: `Thin ${suffix}` }, "test")
    const rich = await createEntity(
      { type: "anime", name: `Rich ${suffix}`, summary: "Has a summary.", imageUrl: "https://example.com/a.jpg" },
      "test",
    )
    created.push(thin!.id, rich!.id)
    const rows = await sitemapEntities(5000)
    expect(rows.some((row) => row.slug === rich!.slug)).toBe(true)
    expect(rows.some((row) => row.slug === thin!.slug)).toBe(false)
  })

  it("updates a name without changing the slug, so old links still work", async () => {
    const entity = await createEntity({ type: "anime", name: `Before ${suffix}` }, "test")
    created.push(entity!.id)
    const updated = await updateEntity(entity!.id, { name: `After ${suffix}` }, "test")
    expect(updated?.name).toBe(`After ${suffix}`)
    expect(updated?.slug).toBe(entity!.slug)
  })

  it("counts a contributor's suggestions against the daily limit", async () => {
    const contributorId = 900000 + Math.floor(Math.random() * 1000)
    for (let index = 0; index < 5; index += 1) {
      const outcome = await suggestEntity({ contributorId, type: "anime", name: `Suggestion ${index} ${suffix}` })
      expect(outcome.ok).toBe(true)
      if (outcome.ok) created.push(outcome.entity.id)
    }
    expect(await pendingSuggestionsToday(contributorId)).toBe(5)
    const sixth = await suggestEntity({ contributorId, type: "anime", name: `Sixth ${suffix}` })
    expect(sixth.ok).toBe(false)
    if (!sixth.ok) expect(sixth.quota).toBe(true)
  })

  it("approves a pending suggestion and rejects another with a reason", async () => {
    const contributorId = 910000 + Math.floor(Math.random() * 1000)
    const one = await suggestEntity({ contributorId, type: "studio", name: `Studio ${suffix}` })
    expect(one.ok).toBe(true)
    if (!one.ok) return
    created.push(one.entity.id)
    expect((await approveSuggestion(one.entity.id, "admin")).ok).toBe(true)
    expect((await getEntityById(one.entity.id))?.status).toBe("active")

    const two = await suggestEntity({ contributorId, type: "studio", name: `Studio Two ${suffix}` })
    if (!two.ok) return
    expect((await rejectSuggestion(two.entity.id, "Not a studio", "admin")).ok).toBe(true)
    expect(await getEntityById(two.entity.id)).toBeNull()
  })

  it("refuses a duplicate AniList id", async () => {
    const anilistId = 700000 + Math.floor(Math.random() * 1000)
    const payload = {
      anilistId,
      kind: "anime" as const,
      title: `Imported ${suffix}`,
      nativeTitle: null,
      englishTitle: null,
      synonyms: [],
      coverImage: null,
      year: 2020,
      format: "TV",
      description: null,
      facts: { format: "TV", year: 2020 },
    }
    const first = await importFromAniList(payload, "admin")
    expect(first.ok).toBe(true)
    if (first.ok) created.push(first.entity.id)

    const second = await importFromAniList(payload, "admin")
    expect(second.ok).toBe(false)
    if (!second.ok) expect(second.existingId).toBe(first.ok ? first.entity.id : undefined)
  })

  it("lists and filters in the admin list", async () => {
    const page = await listEntities({ type: "anime", status: "active", pageSize: 100 })
    expect(page).not.toBeNull()
    expect(page!.rows.every((row) => row.type === "anime")).toBe(true)
  })
})
