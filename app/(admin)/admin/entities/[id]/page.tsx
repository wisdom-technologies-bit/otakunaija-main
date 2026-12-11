import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { requireAdminSession } from "@/lib/contributors/session"
import { entitiesAvailable, getEntityById, mentionedEntities } from "@/lib/entities/queries"
import { sql } from "@/lib/db"
import { EntityForm } from "@/components/admin/entity-form"
import { deleteEntityAction, linkSeriesAction, mergeEntityAction, toggleEntityHiddenAction } from "@/app/actions/entities"
import { ENTITY_TYPE_LABELS } from "@/lib/entities/types"

export const metadata: Metadata = { title: "Edit entity" }
export const dynamic = "force-dynamic"

export default async function EditEntityPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminSession()
  if (!(await entitiesAvailable())) {
    return (
      <main className="p-6">
        <h1 className="font-display text-xl font-semibold">Edit entity</h1>
        <p className="mt-2 text-sm text-muted-foreground">Run <code>docs/sql/entities-53.sql</code> first.</p>
      </main>
    )
  }

  const { id } = await params
  const entityId = Number(id)
  const entity = await getEntityById(entityId)
  if (!entity) notFound()

  const series = (await sql`SELECT id, title FROM series ORDER BY title ASC LIMIT 300`) as { id: number; title: string }[]
  const candidates = (await sql`
    SELECT id, name FROM entities
     WHERE type = ${entity.type} AND id <> ${entityId} AND status IN ('active','pending')
     ORDER BY name ASC LIMIT 100
  `) as { id: number; name: string }[]
  const mentions = await mentionedEntities("post", entityId)

  return (
    <main className="mx-auto max-w-3xl p-4 sm:p-6">
      <Link href="/admin/entities" className="text-xs text-muted-foreground underline">
        ← Entities
      </Link>
      <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-display text-xl font-semibold">{entity.name}</h1>
        <span className="text-xs text-muted-foreground">
          {ENTITY_TYPE_LABELS[entity.type]} · {entity.status}
          {entity.anilistId ? ` · AniList ${entity.anilistId}` : ""}
        </span>
      </div>

      <div className="mt-4">
        <EntityForm
          entity={entity}
          seriesOptions={series.map((row) => ({ id: Number(row.id), title: String(row.title) }))}
        />
      </div>

      <section className="mt-6 rounded-xl border border-border p-4">
        <h2 className="text-sm font-semibold">Link to a series</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Points this entity at an existing series record so the page can offer “Watch on OtakuNaija”.
        </p>
        <form action={linkSeriesAction} className="mt-2 flex flex-wrap items-center gap-2">
          <input type="hidden" name="entityId" value={entity.id} />
          <select
            name="seriesId"
            defaultValue={entity.siteSeriesId ? String(entity.siteSeriesId) : ""}
            className="rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          >
            <option value="">Not linked</option>
            {series.map((row) => (
              <option key={row.id} value={row.id}>
                {row.title}
              </option>
            ))}
          </select>
          <button type="submit" className="studio-tap rounded-md border border-border px-2 py-1.5 text-sm">
            Save link
          </button>
        </form>
      </section>

      {candidates.length > 0 ? (
        <section className="mt-4 rounded-xl border border-border p-4">
          <h2 className="text-sm font-semibold">Merge into another {ENTITY_TYPE_LABELS[entity.type].toLowerCase()}</h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Mentions move to the survivor and this address starts redirecting there. This cannot be undone from the
            screen, so check both names first.
          </p>
          <form action={mergeEntityAction} className="mt-2 flex flex-wrap items-center gap-2">
            <input type="hidden" name="fromId" value={entity.id} />
            <select
              name="intoId"
              defaultValue=""
              required
              className="min-w-0 flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            >
              <option value="">Choose the survivor…</option>
              {candidates.map((row) => (
                <option key={row.id} value={row.id}>
                  {row.name}
                </option>
              ))}
            </select>
            <button type="submit" className="studio-tap rounded-md border border-border px-2 py-1.5 text-sm">
              Merge
            </button>
          </form>
        </section>
      ) : null}

      <section className="mt-4 rounded-xl border border-border p-4">
        <h2 className="text-sm font-semibold">Visibility and deletion</h2>
        <p className="mt-1 text-xs text-muted-foreground">
          {mentions.length} published article{mentions.length === 1 ? "" : "s"} mention this entity.
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <form action={toggleEntityHiddenAction}>
            <input type="hidden" name="id" value={entity.id} />
            <input type="hidden" name="hidden" value={entity.status === "hidden" ? "0" : "1"} />
            <button type="submit" className="studio-tap rounded-md border border-border px-2 py-1.5 text-sm">
              {entity.status === "hidden" ? "Unhide" : "Hide"}
            </button>
          </form>
          {mentions.length === 0 ? (
            <form action={deleteEntityAction}>
              <input type="hidden" name="id" value={entity.id} />
              <button type="submit" className="studio-tap rounded-md border border-destructive/40 px-2 py-1.5 text-sm text-destructive">
                Delete
              </button>
            </form>
          ) : (
            <span className="self-center text-xs text-muted-foreground">
              Delete is refused while articles mention it. Hide or merge instead.
            </span>
          )}
        </div>
      </section>

      <p className="mt-4 text-xs text-muted-foreground">
        Merging lives on the list screen so both entities are visible side by side:{" "}
        <Link href="/admin/entities" className="underline">
          Entities
        </Link>
        .
      </p>
    </main>
  )
}
