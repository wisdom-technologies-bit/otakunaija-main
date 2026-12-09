/**
 * How a post will look when someone else shares it.
 *
 * Every platform cuts the same three strings at a different length, and the
 * cut is where an article loses its meaning ("Solo Leveling season 3 is
 * coming, and here is everything we know about the..." -> "Solo Leveling
 * season 3 is coming, and here is..."). This module decides the strings once,
 * so the simulator in the editor and any future OG tag rendering cannot drift.
 */

export type PreviewInput = {
  title: string
  excerpt: string
  slug: string
  coverImage?: string | null
  siteName?: string
  siteUrl?: string
}

export type PreviewCard = {
  id: "google" | "x" | "whatsapp" | "facebook"
  label: string
  title: string
  description: string
  /** Shown as the source line: a bare domain on X, a breadcrumb on Google. */
  source: string
  image?: string | null
  /** True when the platform will cut the title or the description. */
  truncated: boolean
}

export type PreviewModel = {
  canonicalUrl: string
  cards: PreviewCard[]
  warnings: string[]
}

const SITE_NAME = "OtakuNaija"
const SITE_URL = "https://otakunaija.name.ng"

/** Cuts on a word boundary, so a preview never ends mid-word. */
export function truncate(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim()
  if (clean.length <= max) return clean
  const cut = clean.slice(0, max - 1)
  const space = cut.lastIndexOf(" ")
  const body = space > max * 0.6 ? cut.slice(0, space) : cut
  return `${body.replace(/[.,;:!?-]+$/, "")}…`
}

const LIMITS = {
  googleTitle: 60,
  googleDescription: 160,
  xTitle: 70,
  xDescription: 200,
  whatsappTitle: 65,
  whatsappDescription: 120,
  facebookTitle: 88,
  facebookDescription: 200,
} as const

export function buildPreview(input: PreviewInput): PreviewModel {
  const siteName = input.siteName ?? SITE_NAME
  const base = (input.siteUrl ?? SITE_URL).replace(/\/$/, "")
  const canonicalUrl = `${base}/blog/${input.slug || "untitled"}`
  const host = base.replace(/^https?:\/\//, "")
  const title = input.title.trim() || "Untitled"
  const excerpt = input.excerpt.trim()

  const cards: PreviewCard[] = [
    {
      id: "google",
      label: "Google",
      title: truncate(title, LIMITS.googleTitle),
      description: truncate(excerpt, LIMITS.googleDescription),
      source: `${host} › blog › ${input.slug || "untitled"}`,
      image: null,
      truncated: title.length > LIMITS.googleTitle || excerpt.length > LIMITS.googleDescription,
    },
    {
      id: "x",
      label: "X",
      title: truncate(title, LIMITS.xTitle),
      description: truncate(excerpt, LIMITS.xDescription),
      source: host,
      image: input.coverImage ?? null,
      truncated: title.length > LIMITS.xTitle || excerpt.length > LIMITS.xDescription,
    },
    {
      id: "whatsapp",
      label: "WhatsApp",
      title: truncate(title, LIMITS.whatsappTitle),
      description: truncate(excerpt, LIMITS.whatsappDescription),
      source: host,
      image: input.coverImage ?? null,
      truncated: title.length > LIMITS.whatsappTitle || excerpt.length > LIMITS.whatsappDescription,
    },
    {
      id: "facebook",
      label: "Facebook",
      title: truncate(title, LIMITS.facebookTitle),
      description: truncate(excerpt, LIMITS.facebookDescription),
      source: host.toUpperCase(),
      image: input.coverImage ?? null,
      truncated: title.length > LIMITS.facebookTitle || excerpt.length > LIMITS.facebookDescription,
    },
  ]

  const warnings: string[] = []
  if (!excerpt) warnings.push("There is no excerpt, so every platform will show a blank description.")
  else if (excerpt.length < 70) warnings.push("The excerpt is short. Most platforms show about 120-160 characters.")
  if (title.length > LIMITS.googleTitle) warnings.push(`Google cuts the title at ${LIMITS.googleTitle} characters.`)
  if (!input.coverImage) warnings.push("Without a cover image the share is text only on X, WhatsApp and Facebook.")

  return { canonicalUrl, cards, warnings }
}
