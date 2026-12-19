import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { mergeRelated, relatedPostsByTags, similarPosts } from "@/lib/related"
import { sql } from "@/lib/db"
import type { Post } from "@/lib/post-meta"

/**
 * Tag-based "related" and full-text "similar" against the local Postgres.
 *
 * Every tag is unique per run, so a seeded post can never tie with a fixture.
 * What matters is the ordering (two shared tags beats one), that a post sharing
 * nothing is never recommended, and that neither list can recommend the article
 * the reader is already on.
 */
const suffix = `r${Date.now().toString(36)}`
const franchise = `franchise-${suffix}`
const studio = `studio-${suffix}`

const mainSlug = `rel-main-${suffix}`
const twoTagSlug = `rel-two-${suffix}`
const oneTagSlug = `rel-one-${suffix}`
const noneSlug = `rel-none-${suffix}`

const mainTitle = `Sakamoto Days ${suffix} Season 2 Trailer Reveals Ending Song`
const mainExcerpt = `The ${suffix} trailer shows the ending song and the new cast.`

async function insertPost(slug: string, title: string, excerpt: string, tags: string[]) {
  await sql`
    INSERT INTO posts (slug, title, excerpt, content, category, tags, published_at)
    VALUES (
      ${slug}, ${title}, ${excerpt}, ${"Body copy."}, ${"News"},
      ARRAY(SELECT jsonb_array_elements_text(${JSON.stringify(tags)}::jsonb)),
      NOW()
    )
  `
}

const post = (slug: string) => ({ slug }) as Post

describe("related and similar articles", () => {
  beforeAll(async () => {
    await insertPost(mainSlug, mainTitle, mainExcerpt, [franchise, studio])
    await insertPost(twoTagSlug, `Sakamoto Days ${suffix} Season 2 Adds New Cast`, `More ${suffix} cast.`, [
      franchise,
      studio,
    ])
    await insertPost(oneTagSlug, `Sakamoto Days ${suffix} Manga Ends`, `The ${suffix} manga run closes.`, [franchise])
    await insertPost(noneSlug, "Weather Report", "Unrelated content.", [`weather-${suffix}`])
  })

  afterAll(async () => {
    await sql`DELETE FROM posts WHERE slug LIKE ${`rel-%-${suffix}`}`
  })

  it("ranks two shared tags above one and drops a post that shares nothing", async () => {
    const rows = await relatedPostsByTags(mainSlug, [franchise, studio], "News", 3)
    expect(rows.map((row) => row.slug)).toEqual([twoTagSlug, oneTagSlug])
  })

  it("returns nothing when the article has no tags", async () => {
    expect(await relatedPostsByTags(mainSlug, [], "News", 3)).toEqual([])
  })

  it("finds wording matches and never the article itself", async () => {
    const rows = await similarPosts(mainSlug, `${mainTitle} ${mainExcerpt}`, [mainSlug], 3)
    const slugs = rows.map((row) => row.slug)
    expect(slugs).toContain(twoTagSlug)
    expect(slugs).toContain(oneTagSlug)
    expect(slugs).not.toContain(noneSlug)
    expect(slugs).not.toContain(mainSlug)
  })

  it("keeps tag matches first, dedupes, and honours the limit", () => {
    const merged = mergeRelated("self", [post("self"), post("a"), post("b")], [post("a"), post("c")], 3)
    expect(merged.map((row) => row.slug)).toEqual(["a", "b", "c"])
  })
})
