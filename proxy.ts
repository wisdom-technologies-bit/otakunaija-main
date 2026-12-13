import { NextResponse, type NextRequest } from "next/server"
import { SESSION_COOKIE, verifySessionToken } from "@/lib/auth"
import { tombstoneFor } from "@/lib/studio/archive"

/**
 * Two jobs:
 *
 *  1. the admin area is behind the session cookie (unchanged);
 *  2. an archived article's old address answers the status it should.
 *
 * Prompt 54 Part 4.6. Archiving DELETES the row from `posts`, so without this
 * the old URL would be a 404 with no explanation. A tombstone means "this was a
 * real article": the reader gets 410 Gone and a friendly page, or a 301 to the
 * replacement an editor chose. The tombstone list is cached for 30 seconds
 * inside lib/studio/archive.ts, so this costs no query per view.
 *
 * The 410 is a REWRITE (the reader stays on the old URL, which is what a 410
 * means) with the status set on the response; if a platform ever ignores that
 * status the page itself is still the right, honest page.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl

  if (pathname === "/admin/login") {
    return NextResponse.next()
  }

  if (pathname.startsWith("/admin")) {
    const token = request.cookies.get(SESSION_COOKIE)?.value
    const session = await verifySessionToken(token)
    if (!session) {
      const url = request.nextUrl.clone()
      url.pathname = "/admin/login"
      url.searchParams.set("from", pathname)
      return NextResponse.redirect(url)
    }
    return NextResponse.next()
  }

  // Only a single-segment article address can be tombstoned.
  const match = /^\/blog\/([^/]+)\/?$/.exec(pathname)
  if (match) {
    const slug = decodeURIComponent(match[1])
    try {
      const tombstone = await tombstoneFor(slug)
      if (tombstone.found) {
        if (tombstone.replacedBy) {
          const url = request.nextUrl.clone()
          url.pathname = `/blog/${tombstone.replacedBy}`
          return NextResponse.redirect(url, 301)
        }
        const url = request.nextUrl.clone()
        url.pathname = "/gone"
        url.searchParams.set("slug", slug)
        return NextResponse.rewrite(url, { status: 410 })
      }
    } catch {
      // A missing table or a cold cache must never take the article down.
    }
  }

  return NextResponse.next()
}

export const config = {
  matcher: ["/admin/:path*", "/blog/:path*"],
}
