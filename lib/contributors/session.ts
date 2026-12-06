/**
 * Server-side session helpers for contributors.
 *
 * `getContributor()` is the only supported way to read "who is writing".
 * It verifies the signature, then checks the database for status and
 * session_version, which is what makes suspension and "sign out everywhere"
 * take effect on the very next request.
 */

import { cookies } from "next/headers"
import { redirect } from "next/navigation"
import { ADMIN_EMAIL, getCurrentSession } from "@/lib/auth"
import {
  CONTRIBUTOR_COOKIE,
  contributorCookieOptions,
  verifyContributorSessionToken,
  type ContributorSession,
} from "./auth"
import { contributorForSession, type ContributorRow } from "./repo"

export type ContributorContext = {
  contributor: ContributorRow
  session: ContributorSession
}

export async function getContributorContext(): Promise<ContributorContext | null> {
  const store = await cookies()
  const token = store.get(CONTRIBUTOR_COOKIE)?.value
  const session = await verifyContributorSessionToken(token)
  if (!session) return null
  const contributor = await contributorForSession(session)
  if (!contributor) return null
  return { contributor, session }
}

/** The signed-in contributor, or null. Never redirects. */
export async function getContributor(): Promise<ContributorRow | null> {
  return (await getContributorContext())?.contributor ?? null
}

/** Page guard: sends anonymous visitors to the sign-in form. */
export async function requireContributor(next = "/contributor"): Promise<ContributorRow> {
  const contributor = await getContributor()
  if (!contributor) {
    redirect(`/contributors/join?next=${encodeURIComponent(next)}`)
  }
  return contributor
}

/** Server-action guard: throws a typed error the action wrapper turns into a message. */
export class NotSignedInError extends Error {
  constructor() {
    super("Sign in to continue")
    this.name = "NotSignedInError"
  }
}

export async function requireContributorForAction(): Promise<ContributorRow> {
  const contributor = await getContributor()
  if (!contributor) throw new NotSignedInError()
  return contributor
}

/**
 * Admin guard for the new /admin pages and actions.
 *
 * This is the existing pattern (lib/auth.ts + ADMIN_EMAIL) made explicit: the
 * admin cookie is signed with SESSION_SECRET and carries an email; the
 * contributor cookie is a different cookie signed with a different secret and
 * carries no email, so it can never satisfy this check.
 */
export async function getAdminSession() {
  const session = await getCurrentSession()
  if (!session) return null
  if (session.email.trim().toLowerCase() !== ADMIN_EMAIL) return null
  return session
}

export async function requireAdminSession() {
  const session = await getAdminSession()
  if (!session) redirect("/admin/login")
  return session
}

/** True when the request carries a valid admin session. Used by tests/docs. */
export async function isAdminRequest(): Promise<boolean> {
  return (await getAdminSession()) !== null
}

export async function setContributorCookie(contributorId: number, sessionVersion: number): Promise<boolean> {
  const { createContributorSessionToken } = await import("./auth")
  const token = await createContributorSessionToken(contributorId, sessionVersion)
  if (!token.ok) return false
  const store = await cookies()
  store.set(CONTRIBUTOR_COOKIE, token.token, contributorCookieOptions())
  return true
}

export async function clearContributorCookie(): Promise<void> {
  const store = await cookies()
  store.set(CONTRIBUTOR_COOKIE, "", { ...contributorCookieOptions(0), maxAge: 0 })
}
