import { NextResponse } from "next/server"
import { getEntityById } from "@/lib/entities/queries"
import { ENTITY_TYPE_LABELS, entityYear } from "@/lib/entities/types"

export const runtime = "nodejs"

/**
 * One entity card for the reader's hover island.
 *
 * Database only: a reader request never reaches AniList. Cached for a minute at
 * the edge, because a popular article's mentions get asked for constantly.
 */
export async function GET(request: Request) {
  const id = Number(new URL(request.url).searchParams.get("id"))
  if (!Number.isInteger(id) || id <= 0) return NextResponse.json({ error: "Bad id" }, { status: 400 })

  const entity = await getEntityById(id)
  if (!entity || entity.status !== "active") return NextResponse.json({ error: "Not found" }, { status: 404 })

  return NextResponse.json(
    {
      id: entity.id,
      type: entity.type,
      typeLabel: ENTITY_TYPE_LABELS[entity.type],
      name: entity.name,
      nativeName: entity.nativeName,
      year: entityYear(entity.facts),
      summary: entity.summary ? entity.summary.slice(0, 180) : null,
      imageUrl: entity.imageUrl,
      href: `/topics/${entity.type}/${entity.slug}`,
    },
    { headers: { "cache-control": "public, max-age=60, stale-while-revalidate=300" } },
  )
}
