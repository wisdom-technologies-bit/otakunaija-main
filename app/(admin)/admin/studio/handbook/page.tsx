import type { Metadata } from "next"
import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import { handbookAvailable, listAllHandbookPages } from "@/lib/contributors/handbook"
import { SeedHandbookButton } from "@/components/admin/seed-handbook-button"

export const metadata: Metadata = { title: "Handbook" }
export const dynamic = "force-dynamic"

/**
 * The handbook editor index.
 *
 * Before prompt 54 this text was JSX and only a developer could change it. It is
 * now rows an editor maintains here, seeded from the prose that shipped so
 * nothing was lost, with revisions in `content_revisions` and a feedback list at
 * /admin/studio/handbook/feedback.
 */
export default async function AdminHandbookPage() {
  await requireAdminSession()
  const available = await handbookAvailable()

  if (!available) {
    return (
      <main className="p-6">
        <h1 className="font-display text-xl font-semibold">Handbook</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          This screen needs a database update. Run <code>docs/sql/reader-54.sql</code> and reload. The public handbook
          keeps working in the meantime: it falls back to the seed text.
        </p>
      </main>
    )
  }

  const pages = await listAllHandbookPages()

  return (
    <main className="mx-auto max-w-4xl p-4 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-xl font-semibold">Handbook</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            The writers&rsquo; handbook. Published pages appear at{" "}
            <Link href="/contributors/handbook" className="underline underline-offset-2">
              /contributors/handbook
            </Link>{" "}
            and inside the dashboard at /contributor/help.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/admin/studio/handbook/feedback"
            className="rounded-lg border border-border px-3 py-1.5 text-sm hover:bg-muted"
          >
            Feedback
          </Link>
          <SeedHandbookButton />
          <Link
            href="/admin/studio/handbook/new"
            className="rounded-lg bg-primary px-3 py-1.5 text-sm font-medium text-primary-foreground"
          >
            New page
          </Link>
        </div>
      </div>

      {pages.length === 0 ? (
        <p className="mt-6 text-sm text-muted-foreground">
          No pages yet. Press <strong>Seed from the shipped handbook</strong> to load the twelve sections.
        </p>
      ) : (
        <table className="mt-6 w-full border-collapse text-sm">
          <thead>
            <tr className="border-b border-border text-left text-xs uppercase tracking-wide text-muted-foreground">
              <th className="py-2">Title</th>
              <th className="py-2">Slug</th>
              <th className="py-2">Order</th>
              <th className="py-2">State</th>
              <th className="py-2">Updated</th>
            </tr>
          </thead>
          <tbody>
            {pages.map((page) => (
              <tr key={page.id} className="border-b border-border/60">
                <td className="py-2">
                  <Link href={`/admin/studio/handbook/${page.slug}`} className="font-medium hover:underline">
                    {page.title}
                  </Link>
                </td>
                <td className="py-2 font-mono text-xs text-muted-foreground">{page.slug}</td>
                <td className="py-2 tabular-nums">{page.sortOrder}</td>
                <td className="py-2">{page.published ? "Published" : "Draft"}</td>
                <td className="py-2 text-xs text-muted-foreground">
                  {page.updatedAt.getTime() > 0 ? page.updatedAt.toISOString().slice(0, 16).replace("T", " ") : "seed"}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </main>
  )
}
