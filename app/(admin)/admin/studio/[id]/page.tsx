import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { sql } from "@/lib/db"
import { BLOG_CATEGORIES } from "@/lib/post-meta"
import { markdownToDoc } from "@/lib/studio/serialize-markdown"
import { normalizeStoredDoc } from "@/lib/studio/normalize"
import type { StudioDoc } from "@/lib/studio/schema"
import { AdminEditor } from "@/components/studio/editor/admin-editor"

export const metadata: Metadata = {
  title: "Studio editor",
  robots: { index: false, follow: false },
}

export const dynamic = "force-dynamic"

type Row = {
  id: number
  title: string
  excerpt: string | null
  category: string | null
  tags: string[] | null
  cover_image: string | null
  content: string | null
  content_json: unknown
  slug: string
}

export default async function AdminStudioPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const postId = Number(id)
  if (!Number.isInteger(postId) || postId <= 0) notFound()

  const rows = (await sql`
    SELECT id, title, excerpt, category, tags, cover_image, content, content_json, slug
      FROM posts
     WHERE id = ${postId}
     LIMIT 1
  `) as unknown as Row[]
  const post = rows[0]
  if (!post) notFound()

  const doc: StudioDoc | null = post.content_json
    ? (normalizeStoredDoc(post.content_json) as StudioDoc)
    : post.content
      ? (normalizeStoredDoc(markdownToDoc(post.content)) as StudioDoc)
      : null

  return (
    <div>
      <div className="mx-auto flex max-w-3xl items-center gap-2 px-3 pt-3 text-xs text-muted-foreground">
        <Link href={`/admin/posts/${post.id}/edit`} className="hover:text-foreground">
          Classic editor
        </Link>
        <Link href={`/blog/${post.slug}`} className="ml-auto hover:text-foreground">
          View on site
        </Link>
      </div>
      <AdminEditor
        id={post.id}
        doc={doc}
        meta={{
          title: post.title ?? "",
          excerpt: post.excerpt ?? "",
          category: post.category ?? "",
          tags: post.tags ?? [],
          coverImage: post.cover_image ?? "",
          coverAlt: "",
          coverCredit: "",
          sources: [],
        }}
        categories={[...BLOG_CATEGORIES]}
      />
    </div>
  )
}
