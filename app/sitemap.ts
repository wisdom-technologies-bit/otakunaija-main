import type { MetadataRoute } from "next"
import { BLOG_CATEGORIES, getAllSlugs } from "@/lib/posts"
import { getAllSeriesWithEpisodesForSitemap } from "@/lib/db/queries"
import { getPublicPollSlugs } from "@/lib/db/queries/polls"
import { listAuthorsWithPosts } from "@/lib/contributors/public"
import { sitemapEntities } from "@/lib/entities/queries"

export const dynamic = "force-dynamic"

const BASE = "https://otakunaija.name.ng"

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const slugs = await getAllSlugs()
  const allSeries = await getAllSeriesWithEpisodesForSitemap()
  const publicPolls = await getPublicPollSlugs()
  // Only authors with at least one published article are listed.
  const authors = await listAuthorsWithPosts()
  // Entity pages only when they are active AND not thin (Part 2.5). The query
  // returns [] when the entity tables are not installed, so this is safe before
  // the SQL is applied.
  const entities = await sitemapEntities()

  const staticRoutes: MetadataRoute.Sitemap = [
    { url: `${BASE}/`, changeFrequency: "daily", priority: 1.0 },
    { url: `${BASE}/blog`, changeFrequency: "daily", priority: 0.9 },
    { url: `${BASE}/about`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${BASE}/contact`, changeFrequency: "monthly", priority: 0.5 },
    { url: `${BASE}/privacy`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE}/terms`, changeFrequency: "yearly", priority: 0.3 },
    { url: `${BASE}/polls`, changeFrequency: "daily", priority: 0.8 },
    // Partner feature page: static, hand-written, indexed like any article.
    { url: `${BASE}/learn-how-to-draw-anime`, changeFrequency: "monthly", priority: 0.7 },
    { url: `${BASE}/japanese-voice-actor-radio`, changeFrequency: "monthly", priority: 0.7 },
    // Public contributor pages. /contributors/join and /contributors/verify are
    // intentionally absent: they are noindex.
    { url: `${BASE}/contributors`, changeFrequency: "weekly", priority: 0.7 },
    { url: `${BASE}/contributors/guidelines`, changeFrequency: "monthly", priority: 0.4 },
    { url: `${BASE}/contributors/terms`, changeFrequency: "monthly", priority: 0.3 },
  ]

  const categoryRoutes: MetadataRoute.Sitemap = BLOG_CATEGORIES.map((c) => ({
    url: `${BASE}/blog?category=${encodeURIComponent(c)}`,
    changeFrequency: "weekly",
    priority: 0.6,
  }))

  const postRoutes: MetadataRoute.Sitemap = slugs.map((s) => ({
    url: `${BASE}/blog/${s.slug}`,
    lastModified: new Date(s.published_at),
    changeFrequency: "weekly",
    priority: 0.8,
  }))

  const episodesLandingRoute: MetadataRoute.Sitemap = [
    { url: `${BASE}/episodes`, changeFrequency: "daily", priority: 0.9 },
    { url: `${BASE}/episodes/upcoming`, changeFrequency: "daily", priority: 0.8 },
  ]

  const seriesRoutes: MetadataRoute.Sitemap = allSeries.map((s) => ({
    url: `${BASE}/episodes/${s.slug}`,
    changeFrequency: "weekly",
    priority: 0.8,
  }))

  const authorRoutes: MetadataRoute.Sitemap = authors.map((author) => ({
    url: `${BASE}/authors/${author.slug}`,
    changeFrequency: "weekly",
    priority: 0.6,
  }))

  const pollRoutes: MetadataRoute.Sitemap = publicPolls.map((poll) => ({
    url: `${BASE}/polls/${poll.slug}`,
    lastModified: poll.updatedAt || undefined,
    changeFrequency: "daily" as const,
    priority: 0.7,
  }))

  const entityRoutes: MetadataRoute.Sitemap = entities.map((entity) => ({
    url: `${BASE}/topics/${entity.type}/${entity.slug}`,
    lastModified: entity.updatedAt ? new Date(entity.updatedAt) : undefined,
    changeFrequency: "weekly" as const,
    priority: 0.6,
  }))

  const episodeRoutes: MetadataRoute.Sitemap = allSeries.flatMap((s) =>
    s.episodes.map((e) => ({
      url: `${BASE}/episodes/${s.slug}/${e.slug}`,
      lastModified: e.publishedAt ? new Date(e.publishedAt) : undefined,
      changeFrequency: "weekly" as const,
      priority: 0.7,
    }))
  )

  return [
    ...staticRoutes,
    ...categoryRoutes,
    ...postRoutes,
    ...episodesLandingRoute,
    ...seriesRoutes,
    ...episodeRoutes,
    ...pollRoutes,
    ...authorRoutes,
    ...entityRoutes,
  ]
}
