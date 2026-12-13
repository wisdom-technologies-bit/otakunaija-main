"use server"

/**
 * "Load more" on an entity page (prompt 54, Part 1.8).
 *
 * The page already paginates with ?page=N, which is the right thing for a
 * crawler and for a reader who shares a link. This action is the same query
 * behind a button, so a reader scrolling a topic with 60 articles does not have
 * to keep clicking through pages. It takes only an entity id and an offset: no
 * ordering, no filter, nothing a caller could use to read an unpublished row,
 * because `articlesForEntity` joins `posts` and `entity_mentions` only.
 */

import { articlesForEntity } from "@/lib/entities/queries"

export type EntityArticlePage = {
  rows: { id: number; slug: string; title: string; excerpt: string | null; publishedAt: string }[]
  total: number
}

export async function loadMoreEntityArticlesAction(input: {
  entityId: number
  offset: number
  pageSize?: number
}): Promise<EntityArticlePage> {
  const entityId = Number(input.entityId)
  const offset = Math.max(0, Number(input.offset) || 0)
  const pageSize = Math.min(Math.max(Number(input.pageSize) || 12, 1), 24)
  if (!Number.isInteger(entityId) || entityId <= 0) return { rows: [], total: 0 }

  const page = Math.floor(offset / pageSize) + 1
  const result = await articlesForEntity(entityId, { page, pageSize })
  return {
    rows: result.rows.map((row) => ({
      id: row.id,
      slug: row.slug,
      title: row.title,
      excerpt: row.excerpt,
      publishedAt: row.publishedAt,
    })),
    total: result.total,
  }
}
