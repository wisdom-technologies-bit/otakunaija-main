import { NextResponse } from "next/server"
import { getContributor } from "@/lib/contributors/session"
import { getAdminSession } from "@/lib/contributors/session"
import { sql } from "@/lib/db"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * The media library, for the editor's "Insert from library" picker.
 *
 * A contributor sees only their own uploads; an admin sees every upload. The
 * scope is decided here, from the session, never from a query parameter.
 */
export async function GET(request: Request) {
  const contributor = await getContributor()
  const admin = contributor ? null : await getAdminSession()
  if (!contributor && !admin) return NextResponse.json({ error: "Sign in to browse the library." }, { status: 401 })

  const url = new URL(request.url)
  const query = (url.searchParams.get("q") ?? "").trim().slice(0, 80)
  const limit = Math.min(Math.max(Number(url.searchParams.get("limit") ?? 24) || 24, 1), 60)
  const contributorId = contributor ? contributor.id : null

  try {
    const rows = (await sql`
      SELECT id, public_id, url, kind, width, height, alt, credit, contributor_id, created_at
        FROM studio_media_assets
       WHERE (${contributorId}::bigint IS NULL OR contributor_id = ${contributorId})
         AND (${query === "" ? null : `%${query}%`}::text IS NULL
              OR public_id ILIKE ${`%${query}%`}
              OR COALESCE(alt, '') ILIKE ${`%${query}%`}
              OR COALESCE(credit, '') ILIKE ${`%${query}%`})
       ORDER BY created_at DESC
       LIMIT ${limit}
    `) as Record<string, unknown>[]
    return NextResponse.json({
      assets: rows.map((row) => ({
        id: Number(row.id),
        publicId: String(row.public_id),
        url: String(row.url),
        kind: String(row.kind),
        width: row.width == null ? null : Number(row.width),
        height: row.height == null ? null : Number(row.height),
        alt: row.alt == null ? null : String(row.alt),
        credit: row.credit == null ? null : String(row.credit),
      })),
    })
  } catch (error) {
    // 42P01: the library table has not been created yet.
    if (typeof error === "object" && error !== null && (error as { code?: string }).code === "42P01") {
      return NextResponse.json({ assets: [], pending: true })
    }
    return NextResponse.json({ error: "The library could not be read." }, { status: 500 })
  }
}
