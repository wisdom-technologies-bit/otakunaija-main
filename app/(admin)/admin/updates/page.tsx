import { requireAdminSession } from "@/lib/contributors/session"
import { recentPostUpdates } from "@/lib/studio/corrections"
import { getAllPosts } from "@/lib/posts"
import { UpdatesManager } from "@/components/admin/updates-manager"

export const metadata = { title: "Updates and corrections" }
export const dynamic = "force-dynamic"

/**
 * The corrections log across every article (prompt 54 Part 3). Staff only.
 */
export default async function UpdatesPage() {
  await requireAdminSession()
  const [updates, posts] = await Promise.all([recentPostUpdates(50), getAllPosts({ limit: 50 })])

  const byId = new Map(posts.map((post) => [post.id, post]))

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold md:text-3xl">Updates and corrections</h1>
        <p className="text-sm text-muted-foreground">
          A dated log shown on the article itself. A correction also moves the article&apos;s &quot;Updated&quot; date.
        </p>
      </div>

      {posts.length === 0 ? (
        <p className="rounded-xl border border-border bg-muted/40 p-4 text-sm text-muted-foreground">
          No live articles yet, so there is nothing to annotate.
        </p>
      ) : (
        <UpdatesManager
          posts={posts.map((post) => ({ id: post.id, title: post.title, slug: post.slug }))}
          initial={updates.map((update) => ({
            id: update.id,
            postId: update.postId,
            postTitle: byId.get(update.postId)?.title ?? update.title,
            postSlug: update.slug || (byId.get(update.postId)?.slug ?? null),
            kind: update.kind,
            summary: update.summary,
            bodyText: update.bodyText,
            pinned: update.pinned,
            createdAt: update.createdAt.toISOString(),
          }))}
        />
      )}
    </div>
  )
}
