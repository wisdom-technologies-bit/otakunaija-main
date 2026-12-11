import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { requireAdminSession } from "@/lib/contributors/session"
import { getHandbookPage, handbookAvailable, handbookRevisions } from "@/lib/contributors/handbook"
import { HandbookEditor } from "@/components/admin/handbook-editor"

export const metadata: Metadata = { title: "Edit handbook page" }
export const dynamic = "force-dynamic"

export default async function EditHandbookPage({ params }: { params: Promise<{ slug: string }> }) {
  await requireAdminSession()
  if (!(await handbookAvailable())) notFound()
  const { slug } = await params
  const page = await getHandbookPage(slug)
  if (!page) notFound()
  const revisions = await handbookRevisions(slug)

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <Link href="/admin/studio/handbook" className="text-xs font-semibold uppercase tracking-wider text-primary hover:underline">
        ← Handbook
      </Link>
      <h1 className="mt-2 font-display text-xl font-semibold">{page.title}</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        Public at{" "}
        <Link href={`/contributors/handbook/${page.slug}`} className="underline underline-offset-2">
          /contributors/handbook/{page.slug}
        </Link>
      </p>
      <div className="mt-6">
        <HandbookEditor
          isNew={false}
          initial={{
            slug: page.slug,
            title: page.title,
            bodyJson: page.bodyJson,
            sortOrder: page.sortOrder,
            published: page.published,
          }}
          revisions={revisions.map((revision) => ({
            id: revision.id,
            version: revision.version,
            createdAt: revision.createdAt.toISOString(),
            editor: revision.editor,
          }))}
        />
      </div>
    </main>
  )
}
