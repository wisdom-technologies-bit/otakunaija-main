import { notFound, redirect } from "next/navigation"

/**
 * `/admin/studio/[id]` predates Prompt 52 and used to be the only way into the
 * studio, with nothing linking to it. The studio is now what
 * `/admin/posts/[id]/edit` renders, so this route keeps old bookmarks working by
 * redirecting instead of rendering a second copy of the editor.
 */
export default async function AdminStudioRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  const postId = Number(id)
  if (!Number.isInteger(postId) || postId <= 0) notFound()
  redirect(`/admin/posts/${postId}/edit`)
}
