import { NextResponse } from "next/server"
import { cookies } from "next/headers"
import {
  CONTRIBUTOR_COOKIE,
  contributorCookieOptions,
  createContributorSessionToken,
  hashMagicLinkToken,
  safeHashEquals,
} from "@/lib/contributors/auth"
import {
  consumeLoginToken,
  findLoginToken,
  getContributorById,
  recordContributorLogin,
} from "@/lib/contributors/repo"
import { verifyIpLimiter } from "@/lib/contributors/rate-limits"
import { currentClientIp } from "@/lib/contributors/request"
import { CONTRIBUTOR_TERMS_VERSION } from "@/lib/contributors/constants"

export const runtime = "nodejs"
export const dynamic = "force-dynamic"

/**
 * Consumes a magic link.
 *
 * POST (not GET) so the token is never in a server access log's request line
 * twice, and so a link preview bot that fetches the page cannot burn the token.
 * The token arrives in the request body from /contributors/verify.
 *
 * Always answers with a fixed shape: { ok, error? } and never echoes the token
 * or the address.
 */
export async function POST(request: Request) {
  const ip = await currentClientIp()
  if (!verifyIpLimiter.attempt(`verify:${ip}`, new Date())) {
    return NextResponse.json({ ok: false, error: "Too many attempts. Try again later." }, { status: 429 })
  }

  let token = ""
  try {
    const body = (await request.json()) as { token?: unknown }
    if (typeof body?.token === "string") token = body.token
  } catch {
    return NextResponse.json({ ok: false, error: "This sign-in link is not valid." }, { status: 400 })
  }

  if (!token || token.length > 200) {
    return NextResponse.json({ ok: false, error: "This sign-in link is not valid." }, { status: 400 })
  }

  const tokenHash = hashMagicLinkToken(token)
  const row = await findLoginToken(tokenHash)

  // Constant-time comparison of the stored hash against the one we computed,
  // even though the lookup already matched it. Belt and braces against a
  // future refactor that changes the lookup.
  if (!row || !safeHashEquals(row.tokenHash, tokenHash)) {
    return NextResponse.json({ ok: false, error: "This sign-in link is not valid or has expired." }, { status: 400 })
  }
  if (row.usedAt) {
    return NextResponse.json({ ok: false, error: "This sign-in link has already been used." }, { status: 400 })
  }
  if (new Date(row.expiresAt).getTime() <= Date.now()) {
    return NextResponse.json({ ok: false, error: "This sign-in link has expired." }, { status: 400 })
  }

  const contributorId = await consumeLoginToken(tokenHash)
  if (!contributorId) {
    // Lost a race with another tab, or the token expired between the checks.
    return NextResponse.json({ ok: false, error: "This sign-in link has already been used." }, { status: 400 })
  }

  const contributor = await getContributorById(contributorId)
  if (!contributor) {
    return NextResponse.json({ ok: false, error: "This account is not available." }, { status: 403 })
  }
  if (contributor.status !== "active") {
    return NextResponse.json(
      { ok: false, error: "This account cannot sign in. Contact support if you think this is a mistake." },
      { status: 403 },
    )
  }

  // The sign-in form required the terms checkbox, so consuming a link is also
  // the acceptance of the current terms version. A version bump therefore asks
  // again on the next sign-in.
  await recordContributorLogin(contributor.id, CONTRIBUTOR_TERMS_VERSION)

  const tokenResult = await createContributorSessionToken(contributor.id, contributor.session_version)
  if (!tokenResult.ok) {
    return NextResponse.json({ ok: false, error: "Sign-in is temporarily unavailable." }, { status: 503 })
  }

  const store = await cookies()
  store.set(CONTRIBUTOR_COOKIE, tokenResult.token, contributorCookieOptions())

  return NextResponse.json({ ok: true, redirect: "/contributor" })
}
