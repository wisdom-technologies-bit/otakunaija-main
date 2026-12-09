import { NextResponse } from "next/server"
import { getContributor } from "@/lib/contributors/session"
import { checkLinks } from "@/lib/studio/link-check"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * "Check links" from the editor.
 *
 * Signed-in only, because it makes the server fetch arbitrary URLs on the
 * caller's behalf. The link rules (http(s) only, no private addresses, a
 * timeout, at most 25 links) live in lib/studio/link-check.ts, so this route
 * only resolves WHO is asking.
 */
export async function POST(request: Request) {
  const contributor = await getContributor()
  if (!contributor) return NextResponse.json({ error: "Sign in to check links." }, { status: 401 })

  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ error: "Send { urls: string[] }." }, { status: 400 })
  }
  const urls = (body as { urls?: unknown })?.urls
  if (!Array.isArray(urls) || urls.some((url) => typeof url !== "string")) {
    return NextResponse.json({ error: "Send { urls: string[] }." }, { status: 400 })
  }

  const results = await checkLinks(urls as string[])
  return NextResponse.json({ ok: true, results })
}
