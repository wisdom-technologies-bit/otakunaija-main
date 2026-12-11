import { NextResponse } from "next/server"
import { getAdminSession, getContributor } from "@/lib/contributors/session"
import { searchEntities } from "@/lib/entities/queries"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Local entity search for the editor's mention picker.
 *
 * Signed-in only: the studio is the only caller, and a pending suggestion must
 * only be visible to the person who made it, which is why the contributor id is
 * taken from the session and never from the query string.
 */
export async function GET(request: Request) {
  const contributor = await getContributor()
  const admin = contributor ? null : await getAdminSession()
  if (!contributor && !admin) return NextResponse.json({ error: "Sign in to search entities." }, { status: 401 })

  const url = new URL(request.url)
  const query = (url.searchParams.get("q") ?? "").slice(0, 80)
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 12) || 12, 1), 30)

  const results = await searchEntities(query, { limit, contributorId: contributor?.id ?? null })
  return NextResponse.json({
    entities: results.map((entity) => ({
      id: entity.id,
      type: entity.type,
      name: entity.name,
      nativeName: entity.nativeName,
      summary: entity.summary,
      imageUrl: entity.imageUrl,
      status: entity.status,
      year: entity.year,
    })),
  })
}
