import type { Metadata } from "next"
import Link from "next/link"
import { notFound } from "next/navigation"
import { requireAdminSession } from "@/lib/contributors/session"
import { getContributorDetailForAdmin } from "@/lib/contributors/admin-queries"
import { listContributorPosts, listSubmissionsForContributor } from "@/lib/contributors/repo"
import {
  saveContributorNotesAction,
  setContributorStatusAction,
  setTrustLevelAction,
  signOutContributorEverywhereAction,
} from "@/app/actions/admin-contributors"
import { TRUST_LEVEL_LABELS, type TrustLevel } from "@/lib/contributors/constants"
import { formatDate } from "@/lib/posts"

export const metadata = { title: "Contributor" }
export const dynamic = "force-dynamic"

export default async function AdminContributorPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdminSession()
  const { id } = await params
  const contributorId = Number(id)
  if (!Number.isInteger(contributorId) || contributorId <= 0) notFound()

  const contributor = await getContributorDetailForAdmin(contributorId)
  if (!contributor) notFound()

  const [posts, submissions] = await Promise.all([
    listContributorPosts(contributor.id, { limit: 50 }),
    listSubmissionsForContributor(contributor.id),
  ])

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold md:text-3xl">{contributor.display_name}</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            {contributor.email} · /authors/{contributor.slug} · joined {formatDate(contributor.created_at)}
          </p>
        </div>
        <Link href="/admin/contributors" className="text-xs font-medium text-primary underline underline-offset-2">
          Back to contributors
        </Link>
      </div>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="space-y-6">
          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Published posts ({posts.length})
            </h2>
            {posts.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">Nothing published yet.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {posts.map((post) => (
                  <li key={post.id} className="flex items-center gap-3 py-2 text-sm">
                    <Link href={`/blog/${post.slug}`} className="min-w-0 flex-1 truncate hover:text-primary">
                      {post.title}
                    </Link>
                    <span className="text-xs text-muted-foreground">{formatDate(post.published_at)}</span>
                    <span className="text-xs text-muted-foreground">{post.views} views</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Submissions ({submissions.length})
            </h2>
            {submissions.length === 0 ? (
              <p className="mt-2 text-xs text-muted-foreground">No submissions.</p>
            ) : (
              <ul className="mt-2 divide-y divide-border">
                {submissions.map((submission) => (
                  <li key={submission.id} className="flex flex-wrap items-center gap-2 py-2 text-sm">
                    <Link
                      href={`/admin/submissions/${submission.id}`}
                      className="min-w-0 flex-1 truncate hover:text-primary"
                    >
                      {submission.title || "Untitled"}
                    </Link>
                    <span className="text-xs text-muted-foreground">{submission.status.replace("_", " ")}</span>
                    <span className="text-xs text-muted-foreground">{submission.word_count} words</span>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Admin notes (never shown to the contributor)
            </h2>
            <form action={saveContributorNotesAction} className="mt-3">
              <input type="hidden" name="id" value={contributor.id} />
              <textarea
                name="notes"
                rows={5}
                defaultValue={contributor.notes ?? ""}
                className="w-full rounded-md border border-border bg-background px-2.5 py-1.5 text-sm"
              />
              <button
                type="submit"
                className="mt-2 rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-background"
              >
                Save notes
              </button>
            </form>
          </section>
        </div>

        <aside className="space-y-6">
          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Account
            </h2>
            <p className="mt-2 text-xs text-muted-foreground">
              Status: <strong className="text-foreground">{contributor.status}</strong> · Trust:{" "}
              {TRUST_LEVEL_LABELS[(contributor.trust_level as TrustLevel) ?? 0]}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Last login: {contributor.last_login_at ? formatDate(contributor.last_login_at) : "never"}
            </p>

            <div className="mt-4 space-y-2">
              {(["active", "suspended", "banned"] as const)
                .filter((status) => status !== contributor.status)
                .map((status) => (
                  <form key={status} action={setContributorStatusAction}>
                    <input type="hidden" name="id" value={contributor.id} />
                    <input type="hidden" name="status" value={status} />
                    <button
                      type="submit"
                      className="w-full rounded-md border border-border px-3 py-1.5 text-xs font-medium capitalize hover:bg-background"
                    >
                      {status === "active" ? "Reinstate" : status}
                    </button>
                  </form>
                ))}
            </div>

            <form action={setTrustLevelAction} className="mt-4">
              <input type="hidden" name="id" value={contributor.id} />
              <label htmlFor="trustLevel" className="block text-xs font-medium text-foreground/70">
                Trust level
              </label>
              <div className="mt-1 flex gap-2">
                <select
                  id="trustLevel"
                  name="trustLevel"
                  defaultValue={String(contributor.trust_level)}
                  className="flex-1 rounded-md border border-border bg-background px-2 py-1.5 text-sm"
                >
                  <option value="0">New (2 waiting, 3/day)</option>
                  <option value="1">Proven (5 waiting, 10/day)</option>
                  <option value="2">Trusted (10 waiting)</option>
                </select>
                <button
                  type="submit"
                  className="rounded-md border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-background"
                >
                  Save
                </button>
              </div>
            </form>

            <form action={signOutContributorEverywhereAction} className="mt-4">
              <input type="hidden" name="id" value={contributor.id} />
              <button
                type="submit"
                className="w-full rounded-md border border-border px-3 py-1.5 text-xs font-medium hover:bg-background"
              >
                Sign out everywhere
              </button>
            </form>
          </section>

          <section className="rounded-xl border border-border bg-card p-4">
            <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
              Public profile
            </h2>
            <p className="mt-2 text-xs text-foreground/75">{contributor.bio || "No bio."}</p>
            <p className="mt-2 text-xs text-muted-foreground">
              Airtm: {contributor.airtm_email || "not given"} (not verified)
            </p>
            {contributor.links && contributor.links.length > 0 ? (
              <ul className="mt-2 space-y-1 text-xs">
                {contributor.links.map((link) => (
                  <li key={link.url}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener nofollow ugc"
                      className="text-primary underline underline-offset-2"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </section>
        </aside>
      </div>
    </div>
  )
}
