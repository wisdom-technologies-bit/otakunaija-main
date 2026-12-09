import type { Metadata } from "next"
import { requireAdminSession } from "@/lib/contributors/session"
import { listMediaLibrary, type MediaLibraryFilters } from "@/lib/studio/media-assets"
import { listContributorOptions } from "@/lib/studio/queries"
import { deleteMediaAssetAction } from "@/app/actions/studio-admin"
import { formatDate } from "@/lib/post-meta"

export const metadata: Metadata = { title: "Media library" }
export const dynamic = "force-dynamic"

/**
 * Every image the studio has accepted, with the questions an editor actually
 * asks: who uploaded it, is it used anywhere, and can I safely delete it.
 *
 * Usage is counted from the documents (posts and drafts), so "unused" means
 * nothing shows it. Only an unused asset can be deleted, and the delete goes to
 * Cloudinary first.
 */
export default async function MediaLibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; kind?: string; contributor?: string; usage?: string; from?: string; to?: string; page?: string }>
}) {
  await requireAdminSession()
  const params = await searchParams
  const filters: MediaLibraryFilters = {
    query: params.q ?? "",
    kind: params.kind ?? "all",
    contributorId: params.contributor ? Number(params.contributor) : null,
    usage: (params.usage as MediaLibraryFilters["usage"]) ?? "all",
    from: params.from ?? null,
    to: params.to ?? null,
    page: Number(params.page ?? 1) || 1,
    pageSize: 40,
  }

  const [library, contributors] = await Promise.all([listMediaLibrary(filters), listContributorOptions()])

  if (library === null) {
    return (
      <main className="p-6">
        <h1 className="font-display text-xl font-semibold">Media library</h1>
        <p className="mt-2 max-w-prose text-sm text-muted-foreground">
          The media library needs a database update. Run <code>docs/sql/studio-52.sql</code> and reload this page.
          Uploads keep working in the meantime; they are just not recorded yet.
        </p>
      </main>
    )
  }

  const pages = Math.max(1, Math.ceil(library.total / library.pageSize))
  const queryString = (page: number) => {
    const next = new URLSearchParams()
    if (filters.query) next.set("q", filters.query)
    if (filters.kind && filters.kind !== "all") next.set("kind", filters.kind)
    if (filters.contributorId) next.set("contributor", String(filters.contributorId))
    if (filters.usage && filters.usage !== "all") next.set("usage", filters.usage)
    if (filters.from) next.set("from", filters.from)
    if (filters.to) next.set("to", filters.to)
    next.set("page", String(page))
    return `/admin/studio/media?${next.toString()}`
  }

  return (
    <main className="mx-auto max-w-6xl p-4 sm:p-6">
      <h1 className="font-display text-xl font-semibold">Media library</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {library.total === 0 ? "No uploads match." : `${library.total} upload${library.total === 1 ? "" : "s"}.`} An
        image used by an article or a draft cannot be deleted.
      </p>

      <form method="get" className="mt-4 grid gap-2 rounded-xl border border-border bg-card/40 p-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className="block lg:col-span-2">
          <span className="text-xs font-medium">Search</span>
          <input
            name="q"
            defaultValue={filters.query}
            placeholder="Filename, alt text or credit"
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium">Kind</span>
          <select name="kind" defaultValue={filters.kind ?? "all"} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm">
            <option value="all">All</option>
            <option value="cover">Cover</option>
            <option value="inline">Inline</option>
            <option value="avatar">Avatar</option>
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium">Uploader</span>
          <select
            name="contributor"
            defaultValue={filters.contributorId ? String(filters.contributorId) : ""}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          >
            <option value="">Anyone</option>
            {contributors.map((person) => (
              <option key={person.id} value={person.id}>
                {person.name}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium">Usage</span>
          <select name="usage" defaultValue={filters.usage ?? "all"} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm">
            <option value="all">All</option>
            <option value="used">Used</option>
            <option value="unused">Unused</option>
          </select>
        </label>
        <div className="flex items-end gap-2">
          <button type="submit" className="studio-tap rounded-md bg-primary px-3 py-1.5 text-sm font-semibold text-primary-foreground">
            Filter
          </button>
          <a href="/admin/studio/media" className="studio-tap rounded-md border border-border px-3 py-1.5 text-sm">
            Reset
          </a>
        </div>
        <label className="block">
          <span className="text-xs font-medium">From</span>
          <input type="date" name="from" defaultValue={filters.from ?? ""} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm" />
        </label>
        <label className="block">
          <span className="text-xs font-medium">To</span>
          <input type="date" name="to" defaultValue={filters.to ?? ""} className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm" />
        </label>
      </form>

      {library.rows.length === 0 ? null : (
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {library.rows.map(({ asset, postUses, draftUses }) => {
            const uses = postUses + draftUses
            return (
              <li key={asset.id} className="studio-card overflow-hidden">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={asset.url}
                  alt={asset.alt ?? ""}
                  width={asset.width ?? 480}
                  height={asset.height ?? 320}
                  loading="lazy"
                  className="h-32 w-full bg-muted object-cover"
                />
                <div className="space-y-1 p-2.5 text-xs">
                  <p className="font-medium">{asset.kind}</p>
                  <p className="truncate text-muted-foreground" title={asset.publicId}>
                    {asset.publicId.split("/").pop()}
                  </p>
                  <p className="text-muted-foreground">
                    {asset.width && asset.height ? `${asset.width}x${asset.height}` : "size unknown"}
                    {asset.bytes ? ` · ${Math.round(asset.bytes / 1024)} KB` : ""}
                  </p>
                  <p className={uses > 0 ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400"}>
                    {uses > 0
                      ? `Used by ${postUses} article${postUses === 1 ? "" : "s"}${draftUses ? `, ${draftUses} draft${draftUses === 1 ? "" : "s"}` : ""}`
                      : "Not used anywhere"}
                  </p>
                  <p className="text-muted-foreground">
                    {asset.contributorId ? `Contributor ${asset.contributorId}` : (asset.adminEmail ?? "Unknown uploader")} ·{" "}
                    {formatDate(asset.createdAt)}
                  </p>
                  {uses === 0 ? (
                    <form action={deleteMediaAssetAction} className="pt-1">
                      <input type="hidden" name="id" value={asset.id} />
                      <label className="flex items-center gap-1.5 text-[11px]">
                        <input type="checkbox" name="confirm" value="1" required className="h-3 w-3" />
                        <span>Confirm delete from Cloudinary</span>
                      </label>
                      <button
                        type="submit"
                        className="studio-tap mt-1 rounded-md border border-destructive/40 px-2 py-1 text-[11px] font-medium text-destructive"
                      >
                        Delete
                      </button>
                    </form>
                  ) : null}
                </div>
              </li>
            )
          })}
        </ul>
      )}

      {pages > 1 ? (
        <nav className="mt-6 flex items-center justify-between text-sm" aria-label="Pages">
          {library.page > 1 ? (
            <a href={queryString(library.page - 1)} className="studio-tap rounded-md border border-border px-3 py-1.5">
              Previous
            </a>
          ) : (
            <span />
          )}
          <span className="text-muted-foreground">
            Page {library.page} of {pages}
          </span>
          {library.page < pages ? (
            <a href={queryString(library.page + 1)} className="studio-tap rounded-md border border-border px-3 py-1.5">
              Next
            </a>
          ) : (
            <span />
          )}
        </nav>
      ) : null}
    </main>
  )
}
