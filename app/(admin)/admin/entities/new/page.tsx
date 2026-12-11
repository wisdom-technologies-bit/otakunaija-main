import type { Metadata } from "next"
import Link from "next/link"
import { requireAdminSession } from "@/lib/contributors/session"
import { entitiesAvailable } from "@/lib/entities/queries"
import { sql } from "@/lib/db"
import { AniListSearch } from "@/components/admin/anilist-search"
import { EntityForm } from "@/components/admin/entity-form"

export const metadata: Metadata = { title: "New entity" }
export const dynamic = "force-dynamic"

/** Two ways in: import from AniList, or type it in by hand. */
export default async function NewEntityPage() {
  await requireAdminSession()
  if (!(await entitiesAvailable())) {
    return (
      <main className="p-6">
        <h1 className="font-display text-xl font-semibold">New entity</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          Run <code>docs/sql/entities-53.sql</code> first. The entity database is not installed.
        </p>
      </main>
    )
  }

  const series = (await sql`SELECT id, title FROM series ORDER BY title ASC LIMIT 300`) as { id: number; title: string }[]

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-6">
      <Link href="/admin/entities" className="text-xs text-muted-foreground underline">
        ← Entities
      </Link>
      <h1 className="mt-2 font-display text-xl font-semibold">New entity</h1>

      <div className="mt-4 space-y-4">
        <AniListSearch />
        <section className="rounded-xl border border-border p-4">
          <h2 className="text-sm font-semibold">Or add one by hand</h2>
          <div className="mt-3">
            <EntityForm seriesOptions={series.map((row) => ({ id: Number(row.id), title: String(row.title) }))} />
          </div>
        </section>
      </div>
    </main>
  )
}
