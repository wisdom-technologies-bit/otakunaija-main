/**
 * Tunables for the writing studio. Plain constants only: this module is imported
 * by client components AND by server code, and by nothing that is marked
 * "use server" (those modules may export async functions only).
 */

/** Trust progression rules. Derived from the same numbers the dashboard shows. */
export const TRUST_RULES = [
  { level: 0, label: "New", approvedToNext: 3 },
  { level: 1, label: "Proven", approvedToNext: 10 },
  { level: 2, label: "Trusted", approvedToNext: null },
] as const

export type TrustRule = (typeof TRUST_RULES)[number]

/** Review expectation when there are fewer than 5 real decisions to measure. */
export const REVIEW_EXPECTATION_FALLBACK_DAYS = 5

/** How many decisions the median review time is computed from. */
export const REVIEW_MEDIAN_SAMPLE = 20

/** Chart window on the overview. */
export const OVERVIEW_CHART_DAYS = 30

/** Articles list page size. */
export const ARTICLES_PAGE_SIZE = 20

export const ANALYTICS_RANGES = [7, 30, 90] as const
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number]

export const ARTICLE_TABS = [
  { key: "all", label: "All", statuses: null },
  { key: "drafts", label: "Drafts", statuses: ["draft"] },
  { key: "in_review", label: "In review", statuses: ["submitted"] },
  { key: "changes", label: "Changes requested", statuses: ["changes_requested"] },
  // Prompt 54 Part 4.8: the workflow's own states, in the order a writer meets
  // them. "Approved" and "Published" are separate because they are: an approved
  // piece can sit unscheduled, and a published one is live.
  { key: "approved", label: "Approved", statuses: ["approved"] },
  { key: "scheduled", label: "Scheduled", statuses: ["scheduled"] },
  { key: "published", label: "Published", statuses: ["published"] },
  { key: "archived", label: "Archived", statuses: ["archived"] },
  { key: "rejected", label: "Rejected", statuses: ["rejected"] },
] as const

export type ArticleTabKey = (typeof ARTICLE_TABS)[number]["key"]

export function tabStatuses(key: string): string[] | null {
  const tab = ARTICLE_TABS.find((entry) => entry.key === key)
  if (!tab || tab.statuses === null) return null
  return [...tab.statuses]
}

export const ARTICLE_SORTS = ["updated", "title", "status", "views"] as const
export type ArticleSort = (typeof ARTICLE_SORTS)[number]

export const NOTIFICATION_KINDS = [
  "submitted",
  "approved",
  "changes_requested",
  "rejected",
  "published",
  "suspended",
  "terms_changed",
] as const
export type NotificationKind = (typeof NOTIFICATION_KINDS)[number]

export const EARNINGS_POOL_PERCENT = 40

export const STUDIO_THEME_STORAGE_KEY = "otakunaija:studio:theme"
export const STUDIO_SIDEBAR_STORAGE_KEY = "otakunaija:studio:sidebar-collapsed"
/** Per-user: the editor's focus mode collapses the sidebar and hides mobile tabs. */
export const STUDIO_EDITOR_FOCUS_STORAGE_KEY = "otakunaija:studio:editor-focus"
