import { NextResponse } from "next/server"
import { getAdminSession } from "@/lib/contributors/session"
import { sql } from "@/lib/db"
import { resolveSlugRedirect } from "@/lib/studio/slug-redirects"
import { normaliseSlugInput } from "@/lib/studio/slug-redirects"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Live slug availability for the admin meta panel (prompt 54, Part 1.5).
 *
 * Admin only: it reports whether a slug is already taken, and whether it shadows
 * a redirect or a live page, which is information an editor needs before
 * renaming something. It never reveals anything about an unpublished draft to a
 * caller who is not signed in as an admin.
 */

/** Paths the site owns. A post may not take one. */
const RESERVED = new Set([
  "blog",
  "admin",
  "api",
  "topics",
  "episodes",
  "contributors",
  "contributor",
  "authors",
  "newsletter",
  "polls",
  "privacy",
  "terms",
  "about",
  "contact",
  "search",
  "rss.xml",
  "sitemap.xml",
  "robots.txt",
])

export type SlugCheck = {
  status: "available" | "taken" | "redirected" | "reserved" | "invalid"
  message: string
}

export async function GET(request: Request) {
  const admin = await getAdminSession()
  if (!admin) return NextResponse.json({ error: "Sign in." }, { status: 401 })

  const url = new URL(request.url)
  const raw = url.searchParams.get("slug") ?? ""
  const postId = Number(url.searchParams.get("postId") ?? 0)

  const slug = normaliseSlugInput(raw)
  if (!slug) {
    return NextResponse.json<SlugCheck>({ status: "invalid", message: "Lowercase letters, numbers and hyphens." })
  }
  if (RESERVED.has(slug)) {
    return NextResponse.json<SlugCheck>({ status: "reserved", message: "That word is a page on the site." })
  }

  try {
    const rows = (await sql`
      SELECT id FROM posts WHERE slug = ${slug} LIMIT 1
    `) as { id: number }[]
    const owner = rows[0] ? Number(rows[0].id) : null
    if (owner !== null && owner !== postId) {
      return NextResponse.json<SlugCheck>({ status: "taken", message: "A live article already uses this slug." })
    }
  } catch {
    // A missing posts table cannot happen in production; treat it as unknown.
  }

  const redirect = await resolveSlugRedirect(slug)
  if (redirect && redirect.toSlug !== slug) {
    return NextResponse.json<SlugCheck>({
      status: "redirected",
      message: `An old address already redirects from here to /blog/${redirect.toSlug}.`,
    })
  }

  return NextResponse.json<SlugCheck>({ status: "available", message: "Available." })
}
