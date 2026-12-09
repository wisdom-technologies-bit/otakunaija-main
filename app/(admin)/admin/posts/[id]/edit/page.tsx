import type { Metadata } from "next"
import { notFound, redirect } from "next/navigation"
import { PostEditor } from "@/components/admin/post-editor"
import { AdminEditor } from "@/components/studio/editor/admin-editor"
import { getAdminPostById } from "@/lib/admin-queries"
import { BLOG_CATEGORIES } from "@/lib/post-meta"
import { markdownToDoc, isLosslessMarkdownRoundTrip } from "@/lib/studio/serialize-markdown"
import { normalizeStoredDoc } from "@/lib/studio/normalize"
import { listTagSuggestions } from "@/lib/studio/queries"
import type { StudioDoc } from "@/lib/studio/schema"
import { hashContent } from "@/lib/studio/hash"

export const metadata: Metadata = { title: "Edit Post" }
export const dynamic = "force-dynamic"

type Params = Promise<{ id: string }>
type SearchParams = Promise<{ created?: string; classic?: string; studio?: string }>

/**
 * `/admin/posts/[id]/edit` opens the studio by default.
 *
 * An existing markdown post is converted to the canonical document on the fly.
 * The conversion is checked with the Prompt 51 round trip first: if it would
 * lose anything, the post opens in the markdown SOURCE editor (the classic form)
 * with an explanation, because silently dropping an article's formatting is
 * worse than a link to the old editor. `?studio=1` forces the studio anyway.
 *
 * `?classic=1` always opens the source editor, for one release.
 */
export default async function EditPostPage({
  params,
  searchParams,
}: {
  params: Params
  searchParams: SearchParams
}) {
  const { id } = await params
  const { created, classic, studio } = await searchParams
  const post = await getAdminPostById(Number(id))
  if (!post) notFound()

  if (classic === "1") {
    return <PostEditor mode="edit" post={post} justCreated={created === "1"} />
  }

  const hasJson = Boolean(post.content_json)
  const markdown = post.content ?? ""
  const lossy = !hasJson && markdown.length > 0 && !isLosslessMarkdownRoundTrip(markdown)

  /*
   * A post whose markdown the studio cannot round-trip is sent to the SOURCE
   * editor by URL, not by rendering it here. Prompt 53, 0B.4: the classic form
   * may only appear when `?classic=1` is in the address, so it is impossible to
   * land in it by accident and a test can assert exactly that.
   */
  if (lossy && studio !== "1") {
    redirect(`/admin/posts/${post.id}/edit?classic=1`)
  }

  const doc: StudioDoc | null = post.content_json
    ? (normalizeStoredDoc(post.content_json) as StudioDoc)
    : markdown
      ? (normalizeStoredDoc(markdownToDoc(markdown)) as StudioDoc)
      : null

  const tagSuggestions = await listTagSuggestions()

  return (
    <AdminEditor
      id={post.id}
      doc={doc}
      initialHash={hashContent(post.content_json ?? null)}
      categories={[...BLOG_CATEGORIES]}
      tagSuggestions={tagSuggestions}
      meta={{
        title: post.title ?? "",
        excerpt: post.excerpt ?? "",
        category: post.category ?? "",
        tags: post.tags ?? [],
        coverImage: post.cover_image ?? "",
        coverAlt: "",
        coverCredit: post.source_name ?? "",
        sources: [],
        slug: post.slug ?? "",
        author: post.author ?? "OtakuNaija Team",
        readTime: post.read_time ?? null,
        featured: Boolean(post.featured),
        trending: Boolean(post.trending),
      }}
    />
  )
}
