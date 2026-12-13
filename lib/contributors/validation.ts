/**
 * Validation for everything the contributor can type.
 *
 * Server actions parse with these schemas; the same helpers are reused by the
 * client checklist so the UI and the server cannot disagree about what "valid"
 * means.
 */

import { z } from "zod"
import {
  BIO_MAX,
  COVER_CREDIT_MAX,
  DISPLAY_NAME_MAX,
  DISPOSABLE_EMAIL_DOMAINS,
  EXCERPT_MAX,
  EXCERPT_MIN,
  LINKS_MAX,
  RESERVED_SLUGS,
  SOURCES_MAX,
  TAG_MAX,
  TAGS_MAX,
  TITLE_MAX,
} from "./constants"

export function normaliseEmail(raw: string): string {
  return raw.trim().toLowerCase()
}

const EMAIL_RE = /^[^\s@]+@[^\s@.]+(\.[^\s@.]+)+$/

export function isValidEmail(raw: string): boolean {
  const email = normaliseEmail(raw)
  return email.length <= 320 && EMAIL_RE.test(email)
}

/** True for a known disposable inbox domain (exact domain or a subdomain). */
export function isDisposableEmail(raw: string): boolean {
  const email = normaliseEmail(raw)
  const at = email.lastIndexOf("@")
  if (at < 0) return false
  const domain = email.slice(at + 1)
  return DISPOSABLE_EMAIL_DOMAINS.some((bad) => domain === bad || domain.endsWith(`.${bad}`))
}

export function emailSchema() {
  return z
    .string()
    .transform(normaliseEmail)
    .refine(isValidEmail, { message: "Enter a valid email address" })
    .refine((value) => !isDisposableEmail(value), {
      message: "Please use a permanent email address, not a disposable inbox",
    })
}

/** Lower-case, hyphen-separated, 2-60 chars, never a reserved route word. */
export function slugify(raw: string): string {
  return raw
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim()
    .replace(/['"]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
}

export function isReservedSlug(slug: string): boolean {
  return RESERVED_SLUGS.has(slug)
}

export function isValidSlug(slug: string): boolean {
  return /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length >= 2 && slug.length <= 60
}

/** Display name suggestion from an email local part: "ada.okafor+anime" -> "Ada Okafor". */
export function displayNameFromEmail(email: string): string {
  const local = normaliseEmail(email).split("@")[0] ?? ""
  const cleaned = local
    .split("+")[0]
    .replace(/[._-]+/g, " ")
    .replace(/[^a-zA-Z0-9 ]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
  if (!cleaned) return "OtakuNaija Contributor"
  const titled = cleaned
    .split(" ")
    .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
    .join(" ")
  return titled.slice(0, DISPLAY_NAME_MAX)
}

/** https only, no credentials, no javascript:/data:. Returns null when invalid. */
export function normaliseHttpsUrl(raw: string): string | null {
  const value = raw.trim()
  if (!value) return null
  let url: URL
  try {
    url = new URL(value)
  } catch {
    return null
  }
  if (url.protocol !== "https:") return null
  if (url.username || url.password) return null
  if (!url.hostname.includes(".")) return null
  return url.toString()
}

export const linkSchema = z.object({
  url: z.string().trim().transform((value, ctx) => {
    const normalised = normaliseHttpsUrl(value)
    if (!normalised) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: "Links must be https:// URLs" })
      return z.NEVER
    }
    return normalised
  }),
  label: z.string().trim().min(1, "Add a label").max(40, "Label is too long"),
})

export const profileSchema = z.object({
  displayName: z.string().trim().min(2, "Display name is too short").max(DISPLAY_NAME_MAX),
  slug: z
    .string()
    .trim()
    .transform(slugify)
    .refine((value) => isValidSlug(value), { message: "Use letters, numbers and hyphens" })
    .refine((value) => !isReservedSlug(value), { message: "That name is taken by the site" }),
  bio: z.string().trim().max(BIO_MAX, `Bio must be ${BIO_MAX} characters or fewer`).optional().default(""),
  country: z.string().trim().max(60).optional().default(""),
  airtmEmail: z
    .string()
    .trim()
    .max(320)
    .optional()
    .default("")
    .refine((value) => value === "" || EMAIL_RE.test(value), { message: "Enter a valid email address" }),
  links: z.array(linkSchema).max(LINKS_MAX, `At most ${LINKS_MAX} links`).optional().default([]),
})

export const signInSchema = z.object({
  email: emailSchema(),
  /** Required on the form every time; re-accepted silently for existing accounts. */
  acceptTerms: z.literal("on", {
    errorMap: () => ({ message: "Please accept the contributor terms to continue" }),
  }),
  /** Honeypot: a real person never fills this. */
  website: z.string().max(0).optional().default(""),
  turnstileToken: z.string().max(4096).optional().default(""),
})

export const submissionDraftSchema = z.object({
  title: z.string().trim().max(TITLE_MAX),
  excerpt: z.string().trim().max(EXCERPT_MAX + 100),
  category: z.string().trim().max(40),
  tags: z.array(z.string().trim().min(1).max(TAG_MAX)).max(TAGS_MAX),
  coverImage: z.string().trim().max(1000),
  coverCredit: z.string().trim().max(COVER_CREDIT_MAX),
  /** Prompt 54 Part 2: the cover's alt text. Optional so an older client still saves. */
  coverAlt: z.string().trim().max(300).optional().default(""),
  contentMd: z.string().max(200_000),
  sources: z
    .array(
      z.object({
        url: z.string().trim().max(1000),
        label: z.string().trim().max(120),
      }),
    )
    .max(SOURCES_MAX),
})

export type ProfileInput = z.infer<typeof profileSchema>
export type SignInInput = z.infer<typeof signInSchema>
export type SubmissionDraftInput = z.infer<typeof submissionDraftSchema>

export function excerptLengthHint(excerpt: string): string | null {
  const length = excerpt.trim().length
  if (length === 0) return "Add a short summary (120 to 200 characters)"
  if (length < EXCERPT_MIN) return `${EXCERPT_MIN - length} more characters needed`
  if (length > EXCERPT_MAX) return `${length - EXCERPT_MAX} characters over the limit`
  return null
}
