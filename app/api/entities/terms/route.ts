import { NextResponse } from "next/server"
import { getAdminSession, getContributor } from "@/lib/contributors/session"
import { listEntityNamesForMatching } from "@/lib/entities/queries"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Names and aliases of active entities, for the editor's auto-suggest.
 *
 * One request per editor session, cached for five minutes by the browser. The
 * editor is the only caller; a reader never needs this and never asks for it.
 */
export async function GET() {
  const contributor = await getContributor()
  const admin = contributor ? null : await getAdminSession()
  if (!contributor && !admin) return NextResponse.json({ error: "Sign in." }, { status: 401 })

  const rows = await listEntityNamesForMatching(500, contributor?.id ?? null)
  return NextResponse.json(
    { entities: rows },
    { headers: { "Cache-Control": "private, max-age=300" } },
  )
}
