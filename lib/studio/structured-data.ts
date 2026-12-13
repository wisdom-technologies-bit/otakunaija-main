/**
 * The article's structured data (prompt 54 Part 2.2).
 *
 * One builder, tested by parsing its own output, so the JSON-LD and the page
 * cannot drift apart. Everything is derived from what is actually stored:
 *
 *  - `wordCount` and `timeRequired` come from the markdown, not from a guess;
 *  - `about` and `mentions` come from the entities the article links, with
 *    `sameAs` to AniList/MAL when those IDs are stored, so a search engine can
 *    connect "Frieren" here to "Frieren" everywhere else;
 *  - `correction` entries come from the update log (Part 3), which is the only
 *    reason `dateModified` is allowed to move;
 *  - `NewsArticle` is used for auto-published news AND for studio posts filed
 *    under News, because both are news to a reader;
 *  - `image` is an array, as Google's article guidance asks.
 */
import type { Entity } from "@/lib/entities/types"
import type { PostUpdate } from "@/lib/studio/corrections"

const SITE = "https://otakunaija.name.ng"

/** schema.org's type for an entity, and where its authority record lives. */
const ENTITY_SCHEMA_TYPE: Record<string, string> = {
  anime: "TVSeries",
  manga: "Book",
  person: "Person",
  character: "Person",
  studio: "Organization",
  company: "Organization",
  event: "Event",
  topic: "Thing",
}

export function sameAsFor(entity: Pick<Entity, "anilistId" | "malId" | "type">): string[] {
  const urls: string[] = []
  if (entity.anilistId) {
    urls.push(
      entity.type === "person"
        ? `https://anilist.co/staff/${entity.anilistId}`
        : `https://anilist.co/${entity.type === "manga" ? "manga" : entity.type === "anime" ? "anime" : "anime"}/${entity.anilistId}`,
    )
  }
  if (entity.malId) {
    urls.push(
      entity.type === "manga"
        ? `https://myanimelist.net/manga/${entity.malId}`
        : entity.type === "person"
          ? `https://myanimelist.net/people/${entity.malId}`
          : `https://myanimelist.net/anime/${entity.malId}`,
    )
  }
  return urls
}

export function countWords(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length
}

export type ArticleJsonLdInput = {
  post: {
    slug: string
    title: string
    excerpt: string
    content: string
    category: string
    tags: string[] | null
    author: string
    published_at: string
    last_modified_at?: string | null
    read_time: number
    source_url?: string | null
    source_name?: string | null
  }
  coverUrl: string
  authorUrl: string
  authorAvatar?: string | null
  entities: Pick<Entity, "name" | "type" | "slug" | "anilistId" | "malId">[]
  corrections: PostUpdate[]
  /** A studio article is authored in-house, so its author is a Person. */
  studioAuthored: boolean
}

export function buildArticleJsonLd(input: ArticleJsonLdInput): Record<string, unknown> {
  const { post } = input
  const url = `${SITE}/blog/${post.slug}`
  const words = countWords(post.content)
  const isNews = post.category === "News" || Boolean(post.source_url)

  const about = input.entities.map((entity) => ({
    "@type": ENTITY_SCHEMA_TYPE[entity.type] ?? "Thing",
    name: entity.name,
    url: `${SITE}/topics/${entity.type}/${entity.slug}`,
    ...(sameAsFor(entity).length ? { sameAs: sameAsFor(entity) } : {}),
  }))

  const correction = input.corrections.map((entry) => ({
    "@type": "CorrectionComment",
    dateCreated: entry.createdAt.toISOString(),
    text: (entry.summary ?? entry.bodyText).slice(0, 300),
  }))

  const publisher = {
    "@type": "Organization",
    name: "OtakuNaija",
    logo: { "@type": "ImageObject", url: `${SITE}/android-chrome-512x512.png` },
  }

  const shared = {
    headline: post.title,
    description: post.excerpt,
    image: [input.coverUrl],
    datePublished: post.published_at,
    dateModified: post.last_modified_at ?? post.published_at,
    wordCount: words,
    // ISO 8601 duration: schema.org wants minutes as PT{n}M.
    timeRequired: `PT${Math.max(1, Math.round(post.read_time || words / 220))}M`,
    articleSection: post.category,
    keywords: (post.tags ?? []).join(", "),
    inLanguage: "en-NG",
    isAccessibleForFree: true,
    url,
    mainEntityOfPage: { "@type": "WebPage", "@id": url },
    ...(about.length ? { about, mentions: about } : {}),
    ...(correction.length ? { correction } : {}),
    author: input.studioAuthored
      ? {
          "@type": "Person",
          name: post.author,
          url: input.authorUrl,
          ...(input.authorAvatar ? { image: input.authorAvatar } : {}),
        }
      : { "@type": "Organization", name: post.author, url: input.authorUrl },
    publisher,
  }

  if (isNews) {
    return {
      "@type": "NewsArticle",
      ...shared,
      ...(post.source_url
        ? { isBasedOn: post.source_url, citation: post.source_url, ...(post.source_name ? { creditText: post.source_name } : {}) }
        : {}),
    }
  }

  return { "@type": "BlogPosting", ...shared }
}
