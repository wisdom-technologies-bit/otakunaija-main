/**
 * Reading and writing entities.
 *
 * Every function here is feature-detected: if docs/sql/entities-53.sql has not
 * been applied, `entitiesAvailable()` is false and the callers show a staff-only
 * "database update pending" notice. Nothing throws a 500 at a reader.
 */
import { unstable_cache, revalidateTag } from "next/cache"
import { sql } from "@/lib/db"
import type {
  Entity,
  EntityFacts,
  EntityMentionInput,
  EntityStatus,
  EntitySummary,
  EntityType,
} from "./types"
import { entityYear, isEntityType } from "./types"

let availability: boolean | null = null

/** True once the entity tables exist. Cached per process after the first look. */
export async function entitiesAvailable(): Promise<boolean> {
  if (availability !== null) return availability
  try {
    const rows = (await sql`SELECT to_regclass('public.entities') IS NOT NULL AS present`) as { present: boolean }[]
    availability = Boolean(rows[0]?.present)
  } catch {
    availability = false
  }
  return availability
}

/** Test hook: forget the cached answer. */
export function resetEntityAvailability(): void {
  availability = null
}

function isMissingTable(error: unknown): boolean {
  return typeof error === "object" && error !== null && (error as { code?: string }).code === "42P01"
}

function asString(value: unknown): string | null {
  return value == null ? null : String(value)
}

/**
 * Log a query failure once per message per process.
 *
 * These reads are feature-detected (the SQL may not be applied yet), but a
 * genuine error must not look like "this article mentions nothing". The first
 * occurrence is logged; repeats of the same message are dropped so a busy page
 * cannot flood the log.
 */
const logged = new Set<string>()
function logOnce(where: string, error: unknown): void {
  const message = error instanceof Error ? error.message : String(error)
  const key = `${where}:${message}`
  if (logged.has(key)) return
  logged.add(key)
  console.error(`[entities] ${where} failed: ${message}`)
}

function mapEntity(row: Record<string, unknown>): Entity {
  return {
    id: Number(row.id),
    type: String(row.type) as EntityType,
    slug: String(row.slug),
    name: String(row.name),
    nativeName: asString(row.native_name),
    aliases: Array.isArray(row.aliases) ? (row.aliases as string[]) : [],
    summary: asString(row.summary),
    bodyMd: asString(row.body_md),
    imagePublicId: asString(row.image_public_id),
    imageUrl: asString(row.image_url),
    imageAlt: asString(row.image_alt),
    imageCredit: asString(row.image_credit),
    facts: (row.facts ?? {}) as EntityFacts,
    anilistId: row.anilist_id == null ? null : Number(row.anilist_id),
    malId: row.mal_id == null ? null : Number(row.mal_id),
    tmdbId: row.tmdb_id == null ? null : Number(row.tmdb_id),
    siteSeriesId: row.site_series_id == null ? null : Number(row.site_series_id),
    status: String(row.status) as EntityStatus,
    mergedIntoId: row.merged_into_id == null ? null : Number(row.merged_into_id),
    createdByType: (row.created_by_type === "contributor" ? "contributor" : "admin") as "admin" | "contributor",
    createdBy: asString(row.created_by),
    createdAt: String(row.created_at),
    updatedAt: String(row.updated_at),
  }
}

function mapSummary(row: Record<string, unknown>): EntitySummary {
  const facts = (row.facts ?? {}) as EntityFacts
  return {
    id: Number(row.id),
    type: String(row.type) as EntityType,
    slug: String(row.slug),
    name: String(row.name),
    nativeName: asString(row.native_name),
    summary: asString(row.summary),
    imageUrl: asString(row.image_url),
    status: String(row.status) as EntityStatus,
    year: entityYear(facts),
  }
}

const SUMMARY_COLUMNS = sql`id, type, slug, name, native_name, summary, image_url, status, facts`

export type EntityListFilters = {
  query?: string
  type?: EntityType | null
  status?: EntityStatus | null
  page?: number
  pageSize?: number
}

export type EntityListPage = { rows: Entity[]; total: number; page: number; pageSize: number }

export async function listEntities(filters: EntityListFilters = {}): Promise<EntityListPage | null> {
  if (!(await entitiesAvailable())) return null
  const page = Math.max(1, Math.floor(filters.page ?? 1))
  const pageSize = Math.min(Math.max(filters.pageSize ?? 25, 1), 100)
  const query = (filters.query ?? "").trim()
  const type = filters.type && isEntityType(filters.type) ? filters.type : null
  const status = filters.status ?? null

  const rows = (await sql`
    SELECT *, count(*) OVER () AS total_count
      FROM entities e
     WHERE (${type}::text IS NULL OR e.type = ${type})
       AND (${status}::text IS NULL OR e.status = ${status})
       AND (${query === "" ? null : `%${query}%`}::text IS NULL
            OR e.name ILIKE ${`%${query}%`}
            OR COALESCE(e.native_name, '') ILIKE ${`%${query}%`}
            OR EXISTS (SELECT 1 FROM unnest(e.aliases) AS a WHERE a ILIKE ${`%${query}%`}))
     ORDER BY e.updated_at DESC
     LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `) as Record<string, unknown>[]

  return {
    rows: rows.map(mapEntity),
    total: rows[0] ? Number(rows[0].total_count) : 0,
    page,
    pageSize,
  }
}

export async function getEntityById(id: number): Promise<Entity | null> {
  if (!(await entitiesAvailable())) return null
  if (!Number.isInteger(id) || id <= 0) return null
  const rows = (await sql`SELECT * FROM entities WHERE id = ${id} LIMIT 1`) as Record<string, unknown>[]
  return rows[0] ? mapEntity(rows[0]) : null
}

/**
 * The entity at this address, following merges.
 *
 * `merged` is returned when the caller should redirect to `entity` (the
 * survivor); the page sends a 301 in that case.
 */
export async function resolveEntityBySlug(
  type: EntityType,
  slug: string,
): Promise<{ entity: Entity; merged: boolean } | null> {
  if (!(await entitiesAvailable())) return null
  const rows = (await sql`
    SELECT * FROM entities WHERE type = ${type} AND slug = ${slug} LIMIT 1
  `) as Record<string, unknown>[]
  if (!rows[0]) return null
  let entity = mapEntity(rows[0])
  if (entity.status !== "merged" || !entity.mergedIntoId) return { entity, merged: false }

  for (let hop = 0; hop < 4; hop += 1) {
    const next = await getEntityById(entity.mergedIntoId)
    if (!next) break
    entity = next
    if (entity.status !== "merged" || !entity.mergedIntoId) break
  }
  return { entity, merged: true }
}

/**
 * The picker's search: ACTIVE entities, plus the caller's own pending ones so a
 * contributor can see the suggestion they just made.
 */
export async function searchEntities(
  query: string,
  options: { limit?: number; contributorId?: number | null } = {},
): Promise<EntitySummary[]> {
  if (!(await entitiesAvailable())) return []
  const q = query.trim()
  const limit = Math.min(Math.max(options.limit ?? 12, 1), 30)
  const contributorId = options.contributorId ?? null
  const like = `%${q}%`

  const rows = (await sql`
    SELECT ${SUMMARY_COLUMNS}
      FROM entities e
     WHERE (e.status = 'active'
            OR (e.status = 'pending' AND ${contributorId}::bigint IS NOT NULL
                AND e.created_by_type = 'contributor' AND e.created_by = ${contributorId?.toString() ?? null}))
       AND (${q === "" ? null : like}::text IS NULL
            OR e.name ILIKE ${like}
            OR COALESCE(e.native_name, '') ILIKE ${like}
            OR EXISTS (SELECT 1 FROM unnest(e.aliases) AS a WHERE a ILIKE ${like}))
     ORDER BY
       CASE WHEN e.name ILIKE ${like} THEN 0 ELSE 1 END,
       e.name ASC
     LIMIT ${limit}
  `) as Record<string, unknown>[]
  return rows.map(mapSummary)
}

/** The exact name/alias match used by auto-suggest. Longest match wins upstream. */
/**
 * The editor's auto-suggest list: names and aliases of active entities.
 *
 * Cached with a TAG rather than a browser `max-age`. Prompt 54 Part 1.8: a new
 * entity used to take up to five minutes to appear in the picker because the
 * only invalidation was a client-side `max-age=300`. Now the list is a tagged
 * server cache, and `bustEntityNameCache()` runs on approve, merge, rename and
 * hide, so a new entity shows up on the next request. The 60-second window is a
 * backstop for a write path that forgets to bust, not the mechanism.
 */
const _entityNames = unstable_cache(
  async (
    limit: number,
    contributorId: number | null,
  ): Promise<{ id: number; type: EntityType; name: string; slug: string; terms: string[]; status: string }[]> => {
    const rows = (await sql`
      SELECT id, type, name, slug, native_name, aliases, status
        FROM entities
       WHERE status = 'active'
          OR (status = 'pending' AND ${contributorId}::bigint IS NOT NULL
              AND created_by_type = 'contributor' AND created_by = ${contributorId?.toString() ?? null})
       ORDER BY updated_at DESC
       LIMIT ${Math.min(Math.max(limit, 1), MATCHING_NAME_LIMIT)}::int
    `) as { id: number; type: string; name: string; slug: string; native_name: string | null; aliases: string[] | null; status: string }[]
    return rows.map((row) => ({
      id: Number(row.id),
      type: row.type as EntityType,
      name: row.name,
      slug: String(row.slug),
      terms: [row.name, row.native_name ?? "", ...(row.aliases ?? [])].map((term) => term.trim()).filter(Boolean),
      status: String(row.status),
    }))
  },
  ["entity-names"],
  { revalidate: 60, tags: ["entity-names"] },
)

/**
 * Every name the matcher may link, for mention detection and autolinking.
 *
 * The default is the whole table, not a sample. It used to default to 500 and
 * every caller passed 800, which silently capped detection: past 800 entities
 * the linker only ever saw the most recently touched rows, so older names
 * stopped producing mentions and links with no error anywhere. Building the
 * Aho-Corasick automaton over tens of thousands of terms costs milliseconds,
 * and the result is cached under the `entity-names` tag, so there is no reason
 * to truncate. `limit` stays only so a caller can ask for a preview.
 */
export const MATCHING_NAME_LIMIT = 20_000

export async function listEntityNamesForMatching(
  limit = MATCHING_NAME_LIMIT,
  contributorId: number | null = null,
): Promise<{ id: number; type: EntityType; name: string; slug: string; terms: string[]; status: string }[]> {
  if (!(await entitiesAvailable())) return []
  try {
    return await _entityNames(limit, contributorId)
  } catch {
    return []
  }
}

/**
 * Invalidate the picker's cache. Called after any write that changes which
 * entities exist, what they are called, or whether they are visible.
 */
export function bustEntityNameCache(): void {
  try {
    revalidateTag("entity-names", "max")
  } catch {
    // Outside a request scope (a script, a test): nothing to revalidate.
  }
}

export function slugifyEntity(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "entity"
}

async function uniqueSlug(type: EntityType, base: string, excludeId?: number): Promise<string> {
  let candidate = slugifyEntity(base)
  for (let n = 2; n < 60; n += 1) {
    const rows = (await sql`
      SELECT id FROM entities WHERE type = ${type} AND slug = ${candidate} LIMIT 1
    `) as { id: number }[]
    if (rows.length === 0 || Number(rows[0].id) === excludeId) return candidate
    candidate = `${slugifyEntity(base)}-${n}`
  }
  return `${slugifyEntity(base)}-${Date.now().toString(36)}`
}

export type EntityInput = {
  type: EntityType
  name: string
  nativeName?: string | null
  aliases?: string[]
  summary?: string | null
  bodyMd?: string | null
  imagePublicId?: string | null
  imageUrl?: string | null
  imageAlt?: string | null
  imageCredit?: string | null
  facts?: EntityFacts
  anilistId?: number | null
  malId?: number | null
  tmdbId?: number | null
  siteSeriesId?: number | null
  status?: EntityStatus
  createdByType?: "admin" | "contributor"
  createdBy?: string | null
  slug?: string
}

function normaliseAliases(aliases: string[] | undefined): string[] {
  if (!aliases) return []
  const seen = new Set<string>()
  const out: string[] = []
  for (const raw of aliases) {
    const value = raw.trim()
    if (!value || seen.has(value.toLowerCase())) continue
    seen.add(value.toLowerCase())
    out.push(value.slice(0, 120))
    if (out.length >= 10) break
  }
  return out
}

export async function createEntity(input: EntityInput, actor: string): Promise<Entity | null> {
  if (!(await entitiesAvailable())) return null
  const slug = input.slug ? await uniqueSlug(input.type, input.slug) : await uniqueSlug(input.type, input.name)
  const aliases = normaliseAliases(input.aliases)
  const rows = (await sql`
    INSERT INTO entities (
      type, slug, name, native_name, aliases, summary, body_md,
      image_public_id, image_url, image_alt, image_credit, facts,
      anilist_id, mal_id, tmdb_id, site_series_id, status, created_by_type, created_by
    ) VALUES (
      ${input.type}, ${slug}, ${input.name.trim().slice(0, 200)}, ${input.nativeName ?? null},
      ${aliases}, ${input.summary?.slice(0, 300) ?? null}, ${input.bodyMd ?? null},
      ${input.imagePublicId ?? null}, ${input.imageUrl ?? null}, ${input.imageAlt ?? null}, ${input.imageCredit ?? null},
      ${JSON.stringify(input.facts ?? {})}::jsonb,
      ${input.anilistId ?? null}, ${input.malId ?? null}, ${input.tmdbId ?? null}, ${input.siteSeriesId ?? null},
      ${input.status ?? "active"}, ${input.createdByType ?? "admin"}, ${input.createdBy ?? null}
    )
    RETURNING *
  `) as Record<string, unknown>[]
  if (!rows[0]) return null
  const entity = mapEntity(rows[0])
  await recordEntityEdit(entity.id, actor, "create", { name: entity.name, type: entity.type })
  return entity
}

export async function updateEntity(
  id: number,
  patch: Partial<EntityInput>,
  actor: string,
): Promise<Entity | null> {
  if (!(await entitiesAvailable())) return null
  const before = await getEntityById(id)
  if (!before) return null

  const name = patch.name !== undefined ? patch.name.trim().slice(0, 200) : before.name
  const slug = patch.slug ? await uniqueSlug(before.type, patch.slug, id) : before.slug
  const aliases = patch.aliases !== undefined ? normaliseAliases(patch.aliases) : before.aliases
  const summary = patch.summary !== undefined ? (patch.summary ? patch.summary.slice(0, 300) : null) : before.summary

  const rows = (await sql`
    UPDATE entities SET
      name = ${name},
      slug = ${slug},
      native_name = ${patch.nativeName !== undefined ? patch.nativeName : before.nativeName},
      aliases = ${aliases},
      summary = ${summary},
      body_md = ${patch.bodyMd !== undefined ? patch.bodyMd : before.bodyMd},
      image_public_id = ${patch.imagePublicId !== undefined ? patch.imagePublicId : before.imagePublicId},
      image_url = ${patch.imageUrl !== undefined ? patch.imageUrl : before.imageUrl},
      image_alt = ${patch.imageAlt !== undefined ? patch.imageAlt : before.imageAlt},
      image_credit = ${patch.imageCredit !== undefined ? patch.imageCredit : before.imageCredit},
      facts = ${JSON.stringify(patch.facts ?? before.facts)}::jsonb,
      site_series_id = ${patch.siteSeriesId !== undefined ? patch.siteSeriesId : before.siteSeriesId},
      status = ${patch.status ?? before.status},
      updated_at = now()
    WHERE id = ${id}
    RETURNING *
  `) as Record<string, unknown>[]
  if (!rows[0]) return null
  const after = mapEntity(rows[0])
  await recordEntityEdit(id, actor, "update", {
    before: { name: before.name, slug: before.slug, summary: before.summary, status: before.status },
    after: { name: after.name, slug: after.slug, summary: after.summary, status: after.status },
  })
  bustEntityNameCache()
  return after
}

export async function recordEntityEdit(
  entityId: number,
  actor: string,
  action: string,
  diff: Record<string, unknown>,
): Promise<void> {
  try {
    await sql`
      INSERT INTO entity_edits (entity_id, actor, action, diff)
      VALUES (${entityId}, ${actor.slice(0, 200)}, ${action.slice(0, 40)}, ${JSON.stringify(diff)}::jsonb)
    `
  } catch (error) {
    if (isMissingTable(error)) return
    throw error
  }
}

/**
 * Merges `fromId` into `intoId`: mentions move, the loser is marked merged, and
 * its page 301s to the survivor (resolveEntityBySlug follows merged_into_id).
 */
export async function mergeEntities(
  fromId: number,
  intoId: number,
  actor: string,
): Promise<{ ok: boolean; error?: string }> {
  if (!(await entitiesAvailable())) return { ok: false, error: "The entity tables are not installed." }
  if (fromId === intoId) return { ok: false, error: "An entity cannot be merged into itself." }
  const [from, into] = await Promise.all([getEntityById(fromId), getEntityById(intoId)])
  if (!from || !into) return { ok: false, error: "One of those entities no longer exists." }
  if (into.status === "merged") return { ok: false, error: "The target is itself merged. Pick the surviving entity." }

  // Move mentions, adding counts where both entities were mentioned in one article.
  const mentions = (await sql`
    SELECT entity_id, source_type, source_id, count, first_position
      FROM entity_mentions WHERE entity_id = ${fromId}
  `) as { entity_id: number; source_type: string; source_id: number; count: number; first_position: number }[]

  for (const mention of mentions) {
    await sql`
      INSERT INTO entity_mentions (entity_id, source_type, source_id, count, first_position)
      VALUES (${intoId}, ${mention.source_type}, ${Number(mention.source_id)}, ${Number(mention.count)}, ${Number(mention.first_position)})
      ON CONFLICT (entity_id, source_type, source_id) DO UPDATE
        SET count = entity_mentions.count + EXCLUDED.count,
            first_position = LEAST(entity_mentions.first_position, EXCLUDED.first_position)
    `
  }
  await sql`DELETE FROM entity_mentions WHERE entity_id = ${fromId}`

  await sql`
    UPDATE entities
       SET status = 'merged', merged_into_id = ${intoId}, updated_at = now()
     WHERE id = ${fromId}
  `
  await recordEntityEdit(fromId, actor, "merge", { into: intoId, movedMentions: mentions.length })
  await recordEntityEdit(intoId, actor, "merge-from", { from: fromId, movedMentions: mentions.length })
  bustEntityNameCache()
  return { ok: true }
}

export async function hideEntity(id: number, hidden: boolean, actor: string): Promise<boolean> {
  if (!(await entitiesAvailable())) return false
  const rows = (await sql`
    UPDATE entities SET status = ${hidden ? "hidden" : "active"}, updated_at = now()
     WHERE id = ${id} AND status <> 'merged'
    RETURNING id
  `) as { id: number }[]
  if (rows[0]) {
    await recordEntityEdit(id, actor, hidden ? "hide" : "unhide", {})
    bustEntityNameCache()
  }
  return Boolean(rows[0])
}

/** Only an entity nothing points at may be deleted. */
export async function deleteEntity(id: number, actor: string): Promise<{ ok: boolean; error?: string }> {
  if (!(await entitiesAvailable())) return { ok: false, error: "The entity tables are not installed." }
  const rows = (await sql`
    SELECT (SELECT count(*) FROM entity_mentions WHERE entity_id = ${id}) AS mentions
  `) as { mentions: number }[]
  if (Number(rows[0]?.mentions ?? 0) > 0) {
    return { ok: false, error: "Articles still mention this entity. Hide or merge it instead." }
  }
  const deleted = (await sql`DELETE FROM entities WHERE id = ${id} RETURNING id`) as { id: number }[]
  if (!deleted[0]) return { ok: false, error: "That entity no longer exists." }
  // No audit row: entity_edits cascades on delete, so a hard delete takes its
  // own history with it. Deleting is only offered for an entity nothing
  // references, and hide/merge (which do keep history) are the normal routes.
  void actor
  bustEntityNameCache()
  return { ok: true }
}

// ---------------------------------------------------------------------------
// Mentions
// ---------------------------------------------------------------------------

/**
 * Rewrites every mention row for one article in one transaction.
 *
 * Delete-then-insert, so an edit that removes a mention removes the row. On
 * unpublish the caller passes an empty list, which removes the article from
 * every entity page at once.
 */
export async function rewriteMentions(
  sourceType: "post" | "submission",
  sourceId: number,
  mentions: EntityMentionInput[],
): Promise<boolean> {
  if (!(await entitiesAvailable())) return false
  const clean = mentions.filter((m) => Number.isInteger(m.entityId) && m.entityId > 0)
  try {
    if (clean.length === 0) {
      await sql`DELETE FROM entity_mentions WHERE source_type = ${sourceType} AND source_id = ${sourceId}`
      return true
    }
    /*
     * One statement: the DELETE and the INSERT share a snapshot, so a reader
     * never sees the article's mentions half-rewritten. (The Neon HTTP driver
     * has no multi-statement transaction, which is why this is a CTE and not
     * BEGIN/COMMIT.)
     *
     * The rows travel as ONE json parameter, unpacked by jsonb_to_recordset,
     * and not as a list of `(…)` tuples joined with `sql.join`. Two reasons,
     * both learned the hard way:
     *
     *  - `@neondatabase/serverless` has no `sql.join` on its tagged template
     *    (only `query`, `unsafe` and `transaction`). The tuple form threw
     *    `sql.join is not a function` on every write in production while
     *    passing against the local `pg` driver, which does implement it. That
     *    is why `entity_mentions` stayed empty while this route answered 200 to
     *    a dry run and 500 to a real one.
     *  - A JSON string needs nothing from the driver beyond a text parameter,
     *    so the statement cannot depend on how a driver serialises arrays.
     */
    const payload = JSON.stringify(
      clean.map((mention) => ({
        entity_id: mention.entityId,
        count: Math.max(1, mention.count),
        first_position: Math.max(0, mention.firstPosition),
      })),
    )
    await sql`
      WITH cleared AS (
        DELETE FROM entity_mentions WHERE source_type = ${sourceType} AND source_id = ${sourceId}
      )
      INSERT INTO entity_mentions (entity_id, source_type, source_id, count, first_position)
      SELECT rows.entity_id, ${sourceType}, ${sourceId}, rows.count, rows.first_position
        FROM jsonb_to_recordset(${payload}::jsonb)
             AS rows(entity_id bigint, count int, first_position int)
      ON CONFLICT (entity_id, source_type, source_id) DO UPDATE
        SET count = EXCLUDED.count, first_position = EXCLUDED.first_position
    `
    return true
  } catch (error) {
    if (isMissingTable(error)) return false
    throw error
  }
}

export type MentionedEntity = EntitySummary & { count: number; firstPosition: number }

/** The "Mentioned in this article" list, in order of first appearance. */
export async function mentionedEntities(sourceType: "post" | "submission", sourceId: number): Promise<MentionedEntity[]> {
  if (!(await entitiesAvailable())) return []
  try {
    const rows = (await sql`
      SELECT e.id, e.type, e.slug, e.name, e.native_name, e.summary, e.image_url, e.status, e.facts,
             m.count, m.first_position
        FROM entity_mentions m
        JOIN entities e ON e.id = m.entity_id
       WHERE m.source_type = ${sourceType} AND m.source_id = ${sourceId}
         AND e.status = 'active'
       ORDER BY m.first_position ASC, e.name ASC
    `) as Record<string, unknown>[]
    return rows.map((row) => ({
      ...mapSummary(row),
      count: Number(row.count),
      firstPosition: Number(row.first_position),
    }))
  } catch (error) {
    if (isMissingTable(error)) return []
    return []
  }
}

export type EntityArticle = { id: number; slug: string; title: string; excerpt: string | null; coverImage: string | null; publishedAt: string }

/** Published articles about an entity, newest first. Unpublished ones vanish. */
export async function articlesForEntity(
  entityId: number,
  options: { page?: number; pageSize?: number } = {},
): Promise<{ rows: EntityArticle[]; total: number }> {
  if (!(await entitiesAvailable())) return { rows: [], total: 0 }
  const pageSize = Math.min(Math.max(options.pageSize ?? 12, 1), 48)
  const page = Math.max(1, options.page ?? 1)
  const rows = (await sql`
    SELECT p.id, p.slug, p.title, p.excerpt, p.cover_image, p.published_at, count(*) OVER () AS total_count
      FROM entity_mentions m
      JOIN posts p ON p.id = m.source_id
     WHERE m.entity_id = ${entityId}
       AND m.source_type = 'post'
       AND p.published_at IS NOT NULL
     ORDER BY p.published_at DESC
     LIMIT ${pageSize} OFFSET ${(page - 1) * pageSize}
  `) as Record<string, unknown>[]
  return {
    rows: rows.map((row) => ({
      id: Number(row.id),
      slug: String(row.slug),
      title: String(row.title),
      excerpt: asString(row.excerpt),
      coverImage: asString(row.cover_image),
      publishedAt: String(row.published_at),
    })),
    total: rows[0] ? Number(rows[0].total_count) : 0,
  }
}

/** Entities mentioned alongside this one, most often first. */
export async function relatedEntities(entityId: number, limit = 8): Promise<MentionedEntity[]> {
  if (!(await entitiesAvailable())) return []
  try {
    const rows = (await sql`
      SELECT e.id, e.type, e.slug, e.name, e.native_name, e.summary, e.image_url, e.status, e.facts,
             count(*)::int AS count, 0 AS first_position
        FROM entity_mentions mine
        JOIN entity_mentions other
          ON other.source_type = mine.source_type
         AND other.source_id = mine.source_id
         AND other.entity_id <> mine.entity_id
        JOIN entities e ON e.id = other.entity_id
        JOIN posts p ON p.id = mine.source_id AND mine.source_type = 'post' AND p.published_at IS NOT NULL
       WHERE mine.entity_id = ${entityId}
         AND e.status = 'active'
       GROUP BY e.id, e.type, e.slug, e.name, e.native_name, e.summary, e.image_url, e.status, e.facts
       ORDER BY count(*) DESC, e.name ASC
       LIMIT ${Math.min(Math.max(limit, 1), 20)}
    `) as Record<string, unknown>[]
    return rows.map((row) => ({
      ...mapSummary(row),
      count: Number(row.count),
      firstPosition: 0,
    }))
  } catch (error) {
    if (isMissingTable(error)) return []
    return []
  }
}

/** Entities that may appear in the sitemap: active and not thin. */
export async function sitemapEntities(limit = 5000): Promise<{ type: string; slug: string; updatedAt: string }[]> {
  if (!(await entitiesAvailable())) return []
  try {
    const rows = (await sql`
      SELECT e.type, e.slug, e.updated_at
        FROM entities e
       WHERE e.status = 'active'
         AND (
           EXISTS (SELECT 1 FROM entity_mentions m JOIN posts p ON p.id = m.source_id
                    WHERE m.entity_id = e.id AND m.source_type = 'post' AND p.published_at IS NOT NULL)
           OR (e.summary IS NOT NULL AND e.image_url IS NOT NULL)
         )
       ORDER BY e.updated_at DESC
       LIMIT ${limit}
    `) as { type: string; slug: string; updated_at: string }[]
    return rows.map((row) => ({ type: row.type, slug: row.slug, updatedAt: String(row.updated_at) }))
  } catch {
    return []
  }
}

/** How many suggestions this contributor has open, for the 5-a-day limit. */
export async function pendingSuggestionsToday(contributorId: number): Promise<number> {
  if (!(await entitiesAvailable())) return 0
  const rows = (await sql`
    SELECT count(*)::int AS n FROM entities
     WHERE status = 'pending' AND created_by_type = 'contributor'
       AND created_by = ${String(contributorId)}
       AND created_at > now() - interval '1 day'
  `) as { n: number }[]
  return Number(rows[0]?.n ?? 0)
}

/** The admin queue of pending suggestions. */
export async function pendingEntityQueue(): Promise<Entity[]> {
  if (!(await entitiesAvailable())) return []
  const rows = (await sql`
    SELECT * FROM entities WHERE status = 'pending' ORDER BY created_at ASC LIMIT 200
  `) as Record<string, unknown>[]
  return rows.map(mapEntity)
}

/** Revalidates the public paths that show an entity. */
export function entityPaths(entity: Pick<Entity, "type" | "slug">): string[] {
  return [`/topics/${entity.type}/${entity.slug}`, "/topics"]
}

/**
 * The map the reader renderer needs to turn mention IDs into links.
 *
 * One query for the whole article, never one per mention, and only public
 * fields: the renderer has no business seeing an entity's audit columns.
 */
export async function entityLinkMap(ids: number[]): Promise<Record<number, { type: string; slug: string; name: string }>> {
  const unique = [...new Set(ids.filter((id) => Number.isInteger(id) && id > 0))].slice(0, 200)
  if (unique.length === 0) return {}
  if (!(await entitiesAvailable())) return {}
  try {
    const rows = (await sql`
      SELECT id, type, slug, name FROM entities
       WHERE id = ANY(${unique}) AND status = 'active'
    `) as { id: number; type: string; slug: string; name: string }[]
    const map: Record<number, { type: string; slug: string; name: string }> = {}
    for (const row of rows) map[Number(row.id)] = { type: String(row.type), slug: String(row.slug), name: String(row.name) }
    return map
  } catch {
    return {}
  }
}

/**
 * The entities an article mentions, in reading order.
 *
 * Reads the rows written at publish, never the document, so the module is one
 * query and the reader page stays a server component.
 */
export async function entitiesForPost(postId: number): Promise<Entity[]> {
  if (!(await entitiesAvailable())) return []
  try {
    const rows = (await sql`
      SELECT e.*
        FROM entity_mentions m
        JOIN entities e ON e.id = m.entity_id
       WHERE m.source_type = 'post' AND m.source_id = ${postId} AND e.status = 'active'
       ORDER BY m.first_position ASC, e.name ASC
       LIMIT 12
    `) as unknown as Record<string, unknown>[]
    return rows.map(mapEntity)
  } catch {
    return []
  }
}

/**
 * Other articles that share at least one entity, most shared first.
 *
 * Deliberately separate from the category-based "related" list: this one is
 * about the subject, not the section, and it disappears when nothing shares a
 * subject rather than filling the slot with something unrelated.
 */
export async function relatedPostsByEntity(
  postId: number,
  limit = 3,
): Promise<{ id: number; slug: string; title: string; excerpt: string; category: string; author: string; cover_image_url: string | null; published_at: Date; read_time: number; shared: number }[]> {
  if (!(await entitiesAvailable())) return []
  try {
    return (await sql`
      SELECT p.id, p.slug, p.title, p.excerpt, p.category, p.author,
             p.cover_image, p.published_at, p.read_time,
             count(DISTINCT mine.entity_id) AS shared
        FROM entity_mentions mine
        JOIN entity_mentions theirs
          ON theirs.entity_id = mine.entity_id
         AND theirs.source_type = 'post'
         AND theirs.source_id <> mine.source_id
        JOIN posts p ON p.id = theirs.source_id
        JOIN entities e ON e.id = mine.entity_id AND e.status = 'active'
       WHERE mine.source_type = 'post' AND mine.source_id = ${postId}
         AND p.published_at IS NOT NULL
       GROUP BY p.id
       ORDER BY shared DESC, p.published_at DESC
       LIMIT ${limit}
    `) as unknown as never[]
  } catch (error) {
    // A missing table is expected before the SQL is applied; anything else is a
    // real bug and must not look like "no related articles".
    if (isMissingTable(error)) return []
    logOnce("relatedPostsByEntity", error)
    return []
  }
}
