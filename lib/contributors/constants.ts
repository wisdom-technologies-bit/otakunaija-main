/**
 * Every tunable for the contributor program lives here.
 *
 * The owner changes a number in this file, not in a page or a query. Nothing
 * in this file is a secret.
 */

/** Bump when the contributor agreement text changes. Contributors are asked to
 *  re-accept it on their next visit, and the new version is stored with the
 *  acceptance. */
export const CONTRIBUTOR_TERMS_VERSION = "2026-02-01-draft-1"

/** "Usually within X days" on /contributors/guidelines and in the FAQ. */
export const REVIEW_SLA_DAYS = 5

/** Placeholders the owner replaces once Phase 2 defines the numbers. */
export const MIN_PAYOUT_PLACEHOLDER = "{{MIN_PAYOUT}}"
export const HOLD_DAYS_PLACEHOLDER = "{{HOLD_DAYS}}"

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

/** Separate from the admin cookie. Never interchangeable. */
export const CONTRIBUTOR_COOKIE = "otakunaija_contributor"

/** Rolling 30-day session. */
export const CONTRIBUTOR_SESSION_TTL_DAYS = 30

/** Magic link lifetime. */
export const MAGIC_LINK_TTL_MS = 15 * 60 * 1000

export const DISPLAY_NAME_MAX = 80
export const BIO_MAX = 500
export const LINKS_MAX = 4
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024

// ---------------------------------------------------------------------------
// Submissions
// ---------------------------------------------------------------------------

export const TITLE_MAX = 200
export const EXCERPT_MIN = 120
export const EXCERPT_MAX = 200
export const TAGS_MAX = 5
export const TAG_MAX = 30
export const SOURCES_MAX = 10
export const BODY_MIN_WORDS = 300
export const BODY_MAX_CHARS = 200_000
/** External (non-OtakuNaija) links allowed in the body before the checklist complains. */
export const BODY_MAX_EXTERNAL_LINKS = 2
export const COVER_CREDIT_MAX = 300
export const INLINE_IMAGE_MAX_BYTES = 3 * 1024 * 1024
export const AUTOSAVE_INTERVAL_MS = 6000

export type TrustLevel = 0 | 1 | 2

export type SubmissionLimits = {
  /** Submissions in `submitted` at the same time. */
  waiting: number
  perDay: number
  perWeek: number
}

/**
 * Phase 1 uses trust level only for these limits. New accounts are level 0.
 * Level 2 has no daily/weekly cap beyond the waiting queue.
 */
export const SUBMISSION_LIMITS: Record<TrustLevel, SubmissionLimits> = {
  0: { waiting: 2, perDay: 3, perWeek: 10 },
  1: { waiting: 5, perDay: 10, perWeek: 30 },
  2: { waiting: 10, perDay: 50, perWeek: 200 },
}

export const TRUST_LEVEL_LABELS: Record<TrustLevel, string> = {
  0: "New",
  1: "Proven",
  2: "Trusted",
}

// ---------------------------------------------------------------------------
// Slugs and identities
// ---------------------------------------------------------------------------

/** Words an author slug may not be, because a route already owns them. */
export const RESERVED_SLUGS = new Set<string>([
  "about",
  "admin",
  "api",
  "authors",
  "blog",
  "contact",
  "contributor",
  "contributors",
  "episodes",
  "login",
  "logout",
  "me",
  "new",
  "newsletter",
  "otakunaija",
  "polls",
  "privacy",
  "profile",
  "rss",
  "search",
  "sitemap",
  "support",
  "terms",
  "verify",
  "write",
])

/**
 * A small, maintained list of disposable inbox providers. Deliberately short:
 * a long list rots and blocks real people. Matched on the exact domain or any
 * subdomain of it.
 */
export const DISPOSABLE_EMAIL_DOMAINS: readonly string[] = [
  "10minutemail.com",
  "20minutemail.com",
  "33mail.com",
  "anonbox.net",
  "burnermail.io",
  "dispostable.com",
  "dropmail.me",
  "emailondeck.com",
  "fakeinbox.com",
  "getnada.com",
  "guerrillamail.com",
  "guerrillamail.net",
  "inboxkitten.com",
  "maildrop.cc",
  "mailinator.com",
  "mailnesia.com",
  "mintemail.com",
  "mohmal.com",
  "sharklasers.com",
  "spam4.me",
  "temp-mail.org",
  "tempmail.com",
  "tempmailo.com",
  "throwawaymail.com",
  "trashmail.com",
  "yopmail.com",
]

// ---------------------------------------------------------------------------
// View quality
// ---------------------------------------------------------------------------

/** A view only counts after this much visible time. */
export const QUALIFIED_MIN_DWELL_MS = 10_000
/** Raw post_view_events rows older than this may be pruned after aggregation. */
export const VIEW_RAW_RETENTION_DAYS = 90
/** A contributor's own sign-in IP is remembered this long for view exclusion. */
export const OWN_IP_LOOKBACK_DAYS = 30

export const VIEW_RATE_LIMIT = {
  /** Beacon requests per IP per minute. */
  perIpPerMinute: 60,
  /** Beacon requests per post per minute (a busy post is still one row per visitor/day). */
  perPostPerMinute: 1200,
} as const

// ---------------------------------------------------------------------------
// Sign-in rate limits (in-process, per instance)
// ---------------------------------------------------------------------------

export const SIGNIN_RATE_LIMITS = {
  perIpPerHour: 5,
  perEmailPerHour: 3,
  globalPerHour: 200,
} as const

/**
 * Rejection reasons an editor must pick from. Data, so it lives here: a
 * `"use server"` module may only export async functions.
 */
export const REJECTION_REASONS = [
  "Copied or insufficiently original",
  "Not anime or manga related",
  "Factually wrong or unsourced",
  "Guidelines breach (hate, piracy, defamation)",
  "Unlabelled promotion",
  "Too thin or low quality",
] as const

export type RejectionReason = (typeof REJECTION_REASONS)[number]
