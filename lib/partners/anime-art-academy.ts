/**
 * Anime Art Academy (AAA) partner links.
 *
 * AAA runs on Teachable, and Teachable's affiliate system credits a sale from
 * the `affcode` query parameter carried by the link a visitor clicks. The code
 * belongs to OtakuNaija and is issued in the AAA affiliate dashboard, so it is
 * read from the environment instead of being hard-coded here:
 *
 *   NEXT_PUBLIC_AAA_AFFCODE=123456_ab12cd34ef
 *
 * Until that variable is set every link still resolves to the real AAA page,
 * it simply will not credit the sale. Nothing else on the site depends on it,
 * and there is no redirect hop or click database: the anchor points straight at
 * the destination, which is what search engines and Teachable both expect.
 */

const AAA_BASE = "https://animeartacademy.com"

/** Teachable affiliate code issued in the AAA dashboard for OtakuNaija. */
const AFFCODE_DEFAULT = "114083_uwvllj8u"

/** Set NEXT_PUBLIC_AAA_AFFCODE to override without touching code. */
export const AAA_AFFCODE = (process.env.NEXT_PUBLIC_AAA_AFFCODE || AFFCODE_DEFAULT).trim()

export const AAA_HAS_AFFCODE = AAA_AFFCODE.length > 0

/**
 * The referral link exactly as issued by Anime Art Academy. It is a Teachable
 * affiliate redirect: it sets the referral cookie, then forwards to their home
 * page. Used where we want their canonical entry point rather than a deep link.
 */
export const AAA_AFFILIATE_REDIRECT =
  "https://animeartacademy.com/a/aff_3yd8r03v/external?affcode=114083_uwvllj8u"

export type AaaCampaign =
  | "learn-how-to-draw-anime"
  | "site-banner"
  | "blog-inline"

type AaaUrlOptions = {
  campaign?: AaaCampaign
  /** Free-form placement label, appended as utm_content for their analytics. */
  content?: string
}

/**
 * Build an outbound AAA link. The affiliate code is first so it survives any
 * client that strips later query parameters.
 */
export function aaaUrl(path = "/", { campaign = "learn-how-to-draw-anime", content }: AaaUrlOptions = {}): string {
  const url = new URL(path, AAA_BASE)
  if (AAA_HAS_AFFCODE) url.searchParams.set("affcode", AAA_AFFCODE)
  url.searchParams.set("utm_source", "otakunaija")
  url.searchParams.set("utm_medium", "referral")
  url.searchParams.set("utm_campaign", campaign)
  if (content) url.searchParams.set("utm_content", content)
  return url.toString()
}

/** Pages on their site that the feature page links to. */
export const AAA_LINKS = {
  home: AAA_AFFILIATE_REDIRECT,
  taster: aaaUrl("/p/anime-art-academy-free-taster-course", { content: "free-taster" }),
  premium: aaaUrl("/p/how-to-draw-anime-and-manga-premium", { content: "premium-course" }),
  allCourses: aaaUrl("/l/products", { content: "all-courses" }),
  activities: aaaUrl("/p/activities", { content: "partners-and-activities" }),
} as const

/** Facts quoted on the page, kept in one place so copy and JSON-LD agree. */
export const AAA_FACTS = {
  name: "Anime Art Academy",
  foundedLocation: "Tokyo, Japan",
  monthlyPriceUsd: 68,
  tasterLessonCount: 2,
  commissionRate: 40,
  cookieDays: 365,
} as const

/** The route this feature lives at. Also used by the sitemap and the drawer. */
export const AAA_PAGE_PATH = "/learn-how-to-draw-anime"
