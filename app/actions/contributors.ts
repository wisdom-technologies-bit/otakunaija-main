"use server"

/**
 * Contributor account actions.
 *
 * Rules applied throughout this file:
 *  - every action re-reads the session itself (never trusts a hidden id)
 *  - every query is scoped by the session's contributor id
 *  - zod parses the input before anything touches SQL
 *  - errors returned to the browser are fixed strings, never an exception
 *    message, a SQL fragment, or an email address
 */

import { redirect } from "next/navigation"
import { revalidatePath } from "next/cache"
import { z } from "zod"
import { newsletterConfig } from "@/lib/newsletter/config"
import {
  bumpContributorSessionVersion,
  createContributor,
  deleteContributorAccount,
  getContributorByEmail,
  createLoginToken,
  hasPublishedPost,
  uniqueContributorSlug,
  updateContributorProfile,
} from "@/lib/contributors/repo"
import { sendSignInEmail } from "@/lib/contributors/email"
import { requestSignIn, SIGN_IN_SENT_MESSAGE } from "@/lib/contributors/sign-in"
import { currentClientIp } from "@/lib/contributors/request"
import {
  clearContributorCookie,
  getContributor,
  requireContributorForAction,
} from "@/lib/contributors/session"
import { isOurImageUrl } from "@/lib/contributors/images"
import {
  isReservedSlug,
  isValidSlug,
  profileSchema,
  signInSchema,
  slugify,
} from "@/lib/contributors/validation"
import { CONTRIBUTOR_TERMS_VERSION } from "@/lib/contributors/constants"

export type FormState = { ok: boolean; message: string; field?: string }

const GENERIC_ERROR = "Something went wrong. Please try again."

function fieldError(error: z.ZodError): FormState {
  const first = error.issues[0]
  const field = typeof first?.path[0] === "string" ? String(first.path[0]) : undefined
  return { ok: false, message: first?.message ?? "Please check the form", field }
}

// ---------------------------------------------------------------------------
// Sign in / out
// ---------------------------------------------------------------------------

export async function requestSignInAction(_prev: FormState | null, formData: FormData): Promise<FormState> {
  const parsed = signInSchema.safeParse({
    email: String(formData.get("email") ?? ""),
    acceptTerms: String(formData.get("acceptTerms") ?? ""),
    website: String(formData.get("website") ?? ""),
    turnstileToken: String(formData.get("cf-turnstile-response") ?? ""),
  })
  if (!parsed.success) return fieldError(parsed.error)

  const ip = await currentClientIp()
  const config = newsletterConfig()

  try {
    const outcome = await requestSignIn(
      {
        email: parsed.data.email,
        acceptTerms: true,
        honeypot: parsed.data.website,
        turnstileToken: parsed.data.turnstileToken,
        ip,
      },
      {
        findByEmail: async (email) => {
          const row = await getContributorByEmail(email)
          return row ? { id: row.id, email: row.email } : null
        },
        createContributor: async (input) => {
          const row = await createContributor({
            ...input,
            termsVersion: CONTRIBUTOR_TERMS_VERSION,
          })
          return { id: row.id, email: row.email }
        },
        uniqueSlug: uniqueContributorSlug,
        createToken: createLoginToken,
        sendEmail: sendSignInEmail,
        siteUrl: config.siteUrl,
      },
    )
    if (outcome.code === "sent") {
      return { ok: true, message: SIGN_IN_SENT_MESSAGE }
    }
    return { ok: false, message: outcome.message }
  } catch {
    // Never echo the error: it could contain an address or SQL.
    return { ok: false, message: GENERIC_ERROR }
  }
}

export async function signOutAction(): Promise<void> {
  await clearContributorCookie()
  redirect("/contributors")
}

export async function signOutEverywhereAction(): Promise<void> {
  const contributor = await getContributor()
  if (contributor) {
    await bumpContributorSessionVersion(contributor.id)
  }
  await clearContributorCookie()
  redirect("/contributors/join?message=signed-out-everywhere")
}

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export async function updateProfileAction(_prev: FormState | null, formData: FormData): Promise<FormState> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const links: { url: string; label: string }[] = []
  for (let i = 0; i < 4; i += 1) {
    const url = String(formData.get(`link_url_${i}`) ?? "").trim()
    const label = String(formData.get(`link_label_${i}`) ?? "").trim()
    if (url || label) links.push({ url, label: label || url })
  }

  const parsed = profileSchema.safeParse({
    displayName: String(formData.get("displayName") ?? ""),
    slug: String(formData.get("slug") ?? ""),
    bio: String(formData.get("bio") ?? ""),
    country: String(formData.get("country") ?? ""),
    airtmEmail: String(formData.get("airtmEmail") ?? ""),
    links,
  })
  if (!parsed.success) return fieldError(parsed.error)

  const data = parsed.data
  const slugChanged = data.slug !== contributor.slug
  if (slugChanged) {
    if (await hasPublishedPost(contributor.id)) {
      return {
        ok: false,
        field: "slug",
        message: "Your public name is fixed now that you have a published post.",
      }
    }
    if (isReservedSlug(data.slug) || !isValidSlug(data.slug)) {
      return { ok: false, field: "slug", message: "That public name is not available." }
    }
  }

  const avatarField = String(formData.get("avatarUrl") ?? "").trim()
  let avatarUrl: string | null = contributor.avatar_url
  if (avatarField !== (contributor.avatar_url ?? "")) {
    if (avatarField && !isOurImageUrl(avatarField)) {
      return { ok: false, field: "avatar", message: "Upload your avatar with the upload button." }
    }
    avatarUrl = avatarField || null
  }

  try {
    const slug = slugChanged ? await uniqueContributorSlug(slugify(data.slug), contributor.id) : contributor.slug
    await updateContributorProfile(contributor.id, {
      displayName: data.displayName,
      slug,
      bio: data.bio ?? "",
      country: data.country ?? "",
      airtmEmail: data.airtmEmail ?? "",
      links: data.links ?? [],
      avatarUrl,
    })
  } catch {
    return { ok: false, message: GENERIC_ERROR }
  }

  revalidatePath("/contributor/profile")
  revalidatePath(`/authors/${contributor.slug}`)
  return { ok: true, message: "Profile saved" }
}

export async function deleteAccountAction(_prev: FormState | null, formData: FormData): Promise<FormState> {
  let contributor
  try {
    contributor = await requireContributorForAction()
  } catch {
    return { ok: false, message: "Sign in to continue" }
  }

  const confirmation = String(formData.get("confirm") ?? "").trim()
  if (confirmation !== "DELETE") {
    return { ok: false, field: "confirm", message: 'Type DELETE to confirm' }
  }

  try {
    await deleteContributorAccount(contributor.id)
  } catch {
    return { ok: false, message: GENERIC_ERROR }
  }
  await clearContributorCookie()
  redirect("/contributors?deleted=1")
}
