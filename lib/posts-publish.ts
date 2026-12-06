/**
 * What happens after a post row is created or updated.
 *
 * Extracted from `createPostAction` so the contributor publish flow and the
 * admin post editor run the SAME code path: the push event the site already
 * enqueues, the admin list refresh, and the cache tags the public pages use.
 *
 * The tag revalidation is the one addition. Before this, `createPostAction` only
 * revalidated `/admin/posts`, and the blog's `unstable_cache` entries could take
 * up to 30 minutes to notice a new post. Nothing else about the admin flow
 * changes.
 */

import { revalidatePath, revalidateTag } from "next/cache"
import { enqueuePushEvent } from "@/lib/push"

/** Cache tags used by lib/posts.ts. */
const POST_TAGS = ["blog-all", "blog-recent", "blog-news", "blog-post", "blog-featured", "sitemap"] as const

export async function afterPostPublish(post: { id: number; slug?: string | null }): Promise<void> {
  void enqueuePushEvent("post", post.id).catch(() => {})

  revalidatePath("/admin/posts")
  revalidatePath("/blog")
  revalidatePath("/")
  if (post.slug) revalidatePath(`/blog/${post.slug}`)
  revalidatePath("/sitemap.xml")
  revalidatePath("/rss.xml")

  for (const tag of POST_TAGS) {
    try {
      revalidateTag(tag, "max")
    } catch {
      // A tag that was never used cannot be revalidated; ignore.
    }
  }
}

/** After a post is removed (admin unpublish uses the same delete path). */
export async function afterPostUnpublish(slug?: string | null): Promise<void> {
  revalidatePath("/admin/posts")
  revalidatePath("/blog")
  revalidatePath("/")
  if (slug) revalidatePath(`/blog/${slug}`)
  revalidatePath("/sitemap.xml")
  for (const tag of POST_TAGS) {
    try {
      revalidateTag(tag, "max")
    } catch {
      // ignore
    }
  }
}
