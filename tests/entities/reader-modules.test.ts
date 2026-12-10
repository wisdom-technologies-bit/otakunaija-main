import { beforeAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"
import { createEntity, entitiesForPost, relatedPostsByEntity, rewriteMentions } from "@/lib/entities/queries"

/**
 * The two reader modules, against the local database.
 *
 * Both read the rows written at publish, never the document, so the thing worth
 * testing is that the rows produce the right list: order for "mentioned in this
 * article", and shared-subject ranking for "more about the same subjects".
 */
const suffix = Date.now().toString(36)
const posts: number[] = []
const entities: number[] = []

async function makePost(title: string) {
  const rows = (await sql`
    INSERT INTO posts (slug, title, excerpt, content, category, author, published_at)
    VALUES (${`module-${suffix}-${posts.length}`}, ${title}, 'An excerpt.', 'Body.', 'News', 'Team', now())
    RETURNING id
  `) as { id: number }[]
  posts.push(Number(rows[0].id))
  return Number(rows[0].id)
}

async function makeEntity(name: string) {
  const entity = await createEntity(
    { type: "anime", name: `${name} ${suffix}`, summary: "A summary." },
    "test@otakunaija.name.ng",
  )
  if (!entity) throw new Error("entity not created")
  entities.push(entity.id)
  return entity.id
}

describe("reader modules", () => {
  let postA = 0
  let postB = 0
  let postC = 0
  let shared = 0
  let second = 0

  beforeAll(async () => {
    postA = await makePost("First article")
    postB = await makePost("Second article")
    postC = await makePost("Third article")
    shared = await makeEntity("Shared")
    second = await makeEntity("Second")

    await rewriteMentions("post", postA, [
      { entityId: shared, count: 1, firstPosition: 10 },
      { entityId: second, count: 1, firstPosition: 200 },
    ])
    // B shares both subjects, C shares one: B must rank first.
    await rewriteMentions("post", postB, [
      { entityId: shared, count: 1, firstPosition: 5 },
      { entityId: second, count: 1, firstPosition: 90 },
    ])
    await rewriteMentions("post", postC, [{ entityId: shared, count: 1, firstPosition: 7 }])
  })

  it("lists the article's entities in reading order", async () => {
    const listed = await entitiesForPost(postA)
    expect(listed.map((entity) => entity.id)).toEqual([shared, second])
  })

  it("ranks related articles by how many subjects they share", async () => {
    const related = await relatedPostsByEntity(postA, 5)
    expect(related.map((row) => Number(row.id))).toEqual([postB, postC])
    expect(Number(related[0].shared)).toBe(2)
  })

  it("never lists the article itself", async () => {
    const related = await relatedPostsByEntity(postA, 5)
    expect(related.some((row) => Number(row.id) === postA)).toBe(false)
  })

  it("returns nothing for an article with no mentions", async () => {
    const empty = await makePost("No mentions")
    expect(await entitiesForPost(empty)).toEqual([])
    expect(await relatedPostsByEntity(empty, 5)).toEqual([])
  })
})
