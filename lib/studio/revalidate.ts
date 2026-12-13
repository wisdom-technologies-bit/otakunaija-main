/**
 * The one list of public surfaces a published, edited or archived article
 * touches (prompt 54 Part 2.1 and 4.4).
 *
 * The reader page is ISR, the blog index and the home sections are cached with
 * `unstable_cache` tags, and the sitemap and RSS are cached routes. Missing one
 * of them is how a correction sits invisible for five minutes, so the list lives
 * here and every caller uses it instead of remembering its own subset.
 *
 * Safe to call outside a request (the cron does): Next's revalidation helpers
 * are no-ops without a cache store, and an unexpected throw is logged once
 * rather than failing the publish that already committed.
 */
import { revalidatePath, revalidateTag } from "next/cache"
import { logOnce } from "@/lib/log-once"

export type RevalidateInput = {
  slug?: string | null
  /** The article's own address, for the author page. */
  contributorSlug?: string | null
  /** Entity slugs the article mentions, so /topics/{type}/{slug} refreshes. */
  entities?: { type: string; slug: string }[]
}

/**
 * Is this the "no request to revalidate from" error?
 *
 * Next throws an invariant when revalidatePath runs outside a request: in a
 * DB-backed test, or from a script. That is not a failure, it is a context that
 * has no cache to clear, so it is swallowed without a log line. Anything else
 * is logged once.
 */
function isNoRequestContext(error: unknown): boolean {
  return error instanceof Error && error.message.includes("static generation store missing")
}

export function safeRevalidatePath(path: string): void {
  try {
    revalidatePath(path)
  } catch (error) {
    if (!isNoRequestContext(error)) logOnce("revalidate-path", error)
  }
}

export function safeRevalidateTag(tag: string): void {
  try {
    // Next 16 requires a cache profile; "max" expires the tagged entries
    // immediately, which is what "the article just changed" means.
    revalidateTag(tag, "max")
  } catch (error) {
    if (!isNoRequestContext(error)) logOnce("revalidate-tag", error)
  }
}

export function revalidatePostSurfaces(input: RevalidateInput = {}): void {
  const paths = new Set<string>([
    "/",
    "/blog",
    "/sitemap.xml",
    "/rss.xml",
    "/topics",
  ])
  if (input.slug) paths.add(`/blog/${input.slug}`)
  if (input.contributorSlug) paths.add(`/authors/${input.contributorSlug}`)
  for (const entity of input.entities ?? []) paths.add(`/topics/${entity.type}/${entity.slug}`)

  for (const path of paths) safeRevalidatePath(path)

  // The tagged caches behind the home page and the listing.
  for (const tag of ["blog-post", "blog-all", "blog-recent", "blog-featured", "blog-trending", "blog-news", "sitemap", "entities"]) {
    safeRevalidateTag(tag)
  }
}
