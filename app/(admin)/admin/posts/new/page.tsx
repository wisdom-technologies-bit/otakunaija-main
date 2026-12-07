import type { Metadata } from "next"
import { PostEditor, type NewsPrefill } from "@/components/admin/post-editor"
import { AdminNewPost } from "@/components/studio/editor/admin-editor"
import { markdownToDoc, isLosslessMarkdownRoundTrip } from "@/lib/studio/serialize-markdown"
import { listTagSuggestions } from "@/lib/studio/queries"
import type { StudioDoc } from "@/lib/studio/schema"
import { BLOG_CATEGORIES } from "@/lib/post-meta"

export const metadata: Metadata = { title: "New Post" }
export const dynamic = "force-dynamic"

/**
 * `/admin/posts/new` opens the studio by default.
 *
 * The classic form is still reachable at `?classic=1` for one release. The
 * news-automation prefill (`?newsId=`) is converted from its markdown to the
 * canonical document, and if that conversion would lose something the writer is
 * told instead of being handed a mangled article.
 */
export default async function NewPostPage({
  searchParams,
}: {
  searchParams: Promise<{ newsId?: string; classic?: string }>
}) {
  const { newsId: rawNewsId, classic } = await searchParams
  const newsId = Number(rawNewsId)
  const hasValidNewsId = Number.isInteger(newsId) && newsId > 0
  let newsPrefill: NewsPrefill | undefined
  let loadFailed = false

  if (hasValidNewsId) {
    try {
      const baseUrl = process.env.NEWS_API_URL
      const apiKey = process.env.NEWS_API_KEY
      if (!baseUrl || !apiKey) throw new Error("News API is not configured")

      const response = await fetch(`${baseUrl.replace(/\/$/, "")}/api/news/${newsId}`, {
        headers: { "X-News-Api-Key": apiKey },
        cache: "no-store",
        signal: AbortSignal.timeout(10_000),
      })
      if (!response.ok) throw new Error(`News API returned ${response.status}`)

      const item = (await response.json()) as {
        id: number
        title: string
        summary: string
        full_content?: string
        link: string
        image_url?: string | null
      }
      newsPrefill = {
        title: item.title,
        excerpt: item.summary,
        content: `Source: [${item.title}](${item.link})\n\n${item.summary}\n\n`,
        cover_image: item.image_url || undefined,
        newsId: item.id,
      }
    } catch {
      loadFailed = true
    }
  }

  const notice = loadFailed ? (
    <div className="mb-4 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-600 dark:text-amber-400">
      Could not load the linked headline. Starting with a blank post.
    </div>
  ) : null

  // The classic (markdown source) editor, kept for one release.
  if (classic === "1") {
    return (
      <>
        {notice}
        <PostEditor mode="create" newsPrefill={newsPrefill} />
      </>
    )
  }

  const doc: StudioDoc | null = newsPrefill
    ? (markdownToDoc(newsPrefill.content) as StudioDoc)
    : null
  const lossy = newsPrefill ? !isLosslessMarkdownRoundTrip(newsPrefill.content) : false
  const tagSuggestions = await listTagSuggestions()

  return (
    <>
      {notice}
      {lossy ? (
        <div className="mx-3 mt-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-600 dark:text-amber-400">
          The linked headline uses formatting the studio cannot represent exactly. Check the text before publishing.
        </div>
      ) : null}
      <AdminNewPost
        doc={doc}
        categories={[...BLOG_CATEGORIES]}
        tagSuggestions={tagSuggestions}
        newsId={hasValidNewsId ? newsId : undefined}
        meta={{
          title: newsPrefill?.title ?? "",
          excerpt: newsPrefill?.excerpt ?? "",
          category: newsPrefill ? "News" : "",
          tags: [],
          coverImage: newsPrefill?.cover_image ?? "",
          coverAlt: "",
          coverCredit: "",
          sources: [],
          slug: "",
          author: "OtakuNaija Team",
          readTime: null,
          featured: false,
          trending: false,
        }}
      />
    </>
  )
}
