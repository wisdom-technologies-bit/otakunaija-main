import { redirect } from "next/navigation"

export const dynamic = "force-dynamic"

/**
 * Old URL kept alive: /contributor/submissions/[id] was the Phase 1 editor
 * route. The studio editor lives at /contributor/articles/[id]/edit now, and
 * every bookmark, email link and event row that points here still works.
 */
export default async function LegacySubmissionRedirect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params
  redirect(`/contributor/articles/${encodeURIComponent(id)}/edit`)
}
