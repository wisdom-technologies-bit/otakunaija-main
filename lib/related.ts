import { cache } from "react"
import { unstable_cache } from "next/cache"
import { sql } from "./db"
import { embedText, toVectorLiteral } from "./blog/embeddings"
import type { Post } from "./post-meta"

/**
 * Two different recommendations for the end of an article.
 *
 * "Related" is subject-based: articles that share a tag. Category alone is a
 * poor relation for the news desk, because every rewritten report is filed under
 * "News", so a category match recommends an arbitrary recent story. A shared tag
 * ("sakamoto days") is the actual subject, so it wins.
 *
 * "Similar" is wording-based: Postgres full-text search over the headline and
 * standfirst. It finds the trailer story and the box-office story that share no
 * tag but are plainly about the same thing, and it needs no embedding provider,
 * no pgvector and no extra dependency.
 *
 * The plain functions are exported so they can be tested against a real
 * database; the cached wrappers are what the page calls.
 */

export async function relatedPostsByTags(
  slug: string,
  tags: string[],
  category: string,
  limit = 3,
): Promise<Post[]> {
  const wanted = tags.map((tag) => tag.trim()).filter(Boolean)
  if (wanted.length === 0) return []
  const rows = await sql`
    WITH wanted AS (
      SELECT jsonb_array_elements_text(${JSON.stringify(wanted)}::jsonb) AS tag
    )
    SELECT p.*, count(*)::int AS shared_tags
    FROM posts p
    JOIN wanted w ON w.tag = ANY(p.tags)
    WHERE p.slug <> ${slug}
      AND p.published_at <= NOW()
      AND p.archived_at IS NULL
    GROUP BY p.id
    ORDER BY shared_tags DESC,
             (p.category = ${category}) DESC,
             p.published_at DESC
    LIMIT ${limit}
  `
  return rows as Post[]
}

const _getRelatedPostsByTags = cache(
  unstable_cache(relatedPostsByTags, ["related-posts-by-tags"], { revalidate: 3600, tags: ["blog-all"] }),
)

export async function getRelatedPostsByTags(
  slug: string,
  tags: string[],
  category: string,
  limit = 3,
): Promise<Post[]> {
  return _getRelatedPostsByTags(slug, tags, category, limit)
}

export async function similarPosts(
  slug: string,
  query: string,
  excludeSlugs: string[],
  limit = 3,
): Promise<Post[]> {
  const text = query.replace(/\s+/g, " ").trim().slice(0, 600)
  if (!text) return []

  // plainto_tsquery ANDs every word, so "Sakamoto Days trailer reveals song"
  // would only match a post containing all of them. Rank on shared terms
  // instead: take Postgres's own lexemes for the query and OR them together.
  // The lexemes are validated so a stray ":" or "&" cannot become tsquery
  // syntax, and an all-stopword headline simply returns no section.
  const termRows = (await sql`
    SELECT tsvector_to_array(to_tsvector('english', ${text})) AS terms
  `) as { terms: string[] | null }[]
  const terms = (termRows[0]?.terms ?? []).filter((term) => /^[a-z0-9_-]+$/.test(term)).slice(0, 24)
  if (terms.length === 0) return []
  const orQuery = terms.join(" | ")

  // Slugs cannot contain a comma, so a comma-joined list is a safe array
  // parameter without handing the driver a JS array.
  const exclude = excludeSlugs.filter(Boolean).join(",")
  const rows = await sql`
    SELECT p.*,
           ts_rank(
             to_tsvector('english', coalesce(p.title, '') || ' ' || coalesce(p.excerpt, '')),
             to_tsquery('english', ${orQuery})
           ) AS similarity
    FROM posts p
    WHERE p.slug <> ${slug}
      AND p.published_at <= NOW()
      AND p.archived_at IS NULL
      AND NOT (p.slug = ANY(string_to_array(${exclude}, ',')))
      AND to_tsvector('english', coalesce(p.title, '') || ' ' || coalesce(p.excerpt, ''))
          @@ to_tsquery('english', ${orQuery})
    ORDER BY similarity DESC, p.published_at DESC
    LIMIT ${limit}
  `
  return rows as Post[]
}

const _getSimilarPosts = cache(
  unstable_cache(similarPosts, ["similar-posts"], { revalidate: 3600, tags: ["blog-all"] }),
)

export async function getSimilarPosts(
  slug: string,
  query: string,
  excludeSlugs: string[],
  limit = 3,
): Promise<Post[]> {
  return _getSimilarPosts(slug, query, excludeSlugs, limit)
}

/**
 * Related articles for one post: tag matches first, then the old category list
 * to top up, with duplicates and the article itself removed.
 */
export function mergeRelated(
  self: string,
  byTag: Post[],
  byCategory: Post[],
  limit = 3,
): Post[] {
  const seen = new Set<string>([self])
  const merged: Post[] = []
  for (const candidate of [...byTag, ...byCategory]) {
    if (!candidate || seen.has(candidate.slug)) continue
    seen.add(candidate.slug)
    merged.push(candidate)
    if (merged.length === limit) break
  }
  return merged
}

/**
 * True when docs/sql/similar-embeddings.sql has been run: the pgvector
 * extension is installed and `posts.embedding` exists. Checked once per process
 * and cached, because it cannot change without a redeploy or a migration.
 */
let embeddingsReady: boolean | null = null

export async function embeddingsAvailable(): Promise<boolean> {
  if (embeddingsReady !== null) return embeddingsReady
  try {
    const rows = (await sql`
      SELECT 1 AS ok
        FROM information_schema.columns
       WHERE table_name = 'posts' AND column_name = 'embedding'
       LIMIT 1
    `) as { ok: number }[]
    embeddingsReady = rows.length > 0
  } catch {
    embeddingsReady = false
  }
  return embeddingsReady
}

/** For tests and for a process that has just run the migration. */
export function resetEmbeddingsAvailability(): void {
  embeddingsReady = null
}

/**
 * Nearest articles by cosine distance in pgvector. Requires the column and the
 * backfill: a post with no embedding is simply not a candidate.
 */
export async function similarPostsByVector(
  slug: string,
  text: string,
  excludeSlugs: string[],
  limit: number,
): Promise<Post[]> {
  const literal = toVectorLiteral(embedText(text))
  const excludeCsv = excludeSlugs.filter(Boolean).join(",")
  const rows = await sql`
    SELECT p.*, 1 - (p.embedding <=> ${literal}::vector) AS similarity
      FROM posts p
     WHERE p.slug <> ${slug}
       AND p.embedding IS NOT NULL
       AND p.published_at <= NOW()
       AND p.archived_at IS NULL
       AND NOT (p.slug = ANY(string_to_array(${excludeCsv}, ',')))
     ORDER BY p.embedding <=> ${literal}::vector
     LIMIT ${limit}::int
  `
  return rows as Post[]
}

/**
 * "Similar articles" for the article page: vectors when the extension is
 * installed, full-text when it is not, so a deploy that lands before the SQL is
 * run keeps working exactly as it does today.
 */
export async function similarArticles(
  slug: string,
  text: string,
  excludeSlugs: string[],
  limit: number,
): Promise<Post[]> {
  if (await embeddingsAvailable()) {
    const byVector = await similarPostsByVector(slug, text, excludeSlugs, limit)
    if (byVector.length > 0) return byVector
  }
  return similarPosts(slug, text, excludeSlugs, limit)
}

const _getSimilarArticles = cache(
  unstable_cache(similarArticles, ["similar-articles"], { revalidate: 3600, tags: ["blog-all"] }),
)

export async function getSimilarArticles(
  slug: string,
  text: string,
  excludeSlugs: string[],
  limit = 3,
): Promise<Post[]> {
  return _getSimilarArticles(slug, text, excludeSlugs, limit)
}
