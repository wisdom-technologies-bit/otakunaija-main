import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import { sql } from "@/lib/db"
import { labelFor, type WorkflowStatus } from "@/lib/studio/workflow"
import { NewDraftForm } from "@/components/admin/new-draft-form"

export const dynamic = "force-dynamic"

type Row = { id: number; title: string | null; status: string; updated_at: string | null }

export default async function AdminDraftsPage() {
  await requireAdminSession()

  const rows = (await sql`
    SELECT id, title, status, updated_at
      FROM contributor_submissions
     WHERE author_kind = 'admin'::text
     ORDER BY updated_at DESC NULLS LAST
     LIMIT 100
  `) as unknown as Row[]

  return (
    <main className="mx-auto w-full max-w-3xl px-4 py-10">
      <header className="mb-6">
        <h1 className="text-2xl font-semibold">Your drafts</h1>
        <p className="mt-1 text-sm text-neutral-600">
          Articles written by staff. Nothing here is public: a draft becomes a post only when it is
          published.
        </p>
      </header>

      <NewDraftForm />

      {rows.length === 0 ? (
        <p className="mt-6 rounded-lg border border-neutral-200 p-6 text-sm text-neutral-600">
          No admin drafts yet.
        </p>
      ) : (
        <ul className="mt-6 divide-y divide-neutral-200 rounded-lg border border-neutral-200">
          {rows.map((row) => (
            <li key={row.id} className="flex flex-wrap items-baseline justify-between gap-2 p-4">
              <Link className="font-medium underline-offset-2 hover:underline" href={`/admin/submissions/${row.id}`}>
                {row.title || `Draft ${row.id}`}
              </Link>
              <span className="rounded-full bg-neutral-100 px-2 py-0.5 text-xs uppercase tracking-wide text-neutral-700">
                {labelFor(row.status as WorkflowStatus)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
