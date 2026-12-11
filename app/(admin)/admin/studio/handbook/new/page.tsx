import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { requireAdminSession } from "@/lib/contributors/session"
import { handbookAvailable } from "@/lib/contributors/handbook"
import { HandbookEditor } from "@/components/admin/handbook-editor"

export const metadata: Metadata = { title: "New handbook page" }
export const dynamic = "force-dynamic"

export default async function NewHandbookPage() {
  await requireAdminSession()
  if (!(await handbookAvailable())) notFound()

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <Link href="/admin/studio/handbook" className="text-xs font-semibold uppercase tracking-wider text-primary hover:underline">
        ← Handbook
      </Link>
      <h1 className="mt-2 font-display text-xl font-semibold">New handbook page</h1>
      <div className="mt-6">
        <HandbookEditor
          isNew
          initial={{ slug: "", title: "", bodyJson: { type: "doc", content: [{ type: "paragraph" }] }, sortOrder: 0, published: true }}
          revisions={[]}
        />
      </div>
    </main>
  )
}
