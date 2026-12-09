import type { Metadata } from "next"
import { requireAdminSession } from "@/lib/contributors/session"
import { listMediaAssets } from "@/lib/studio/media-assets"
import { formatDate } from "@/lib/post-meta"

export const metadata: Metadata = { title: "Media library" }
export const dynamic = "force-dynamic"

/**
 * Every image the studio has accepted, newest first.
 *
 * Read-only on purpose: an asset is described by the article that uses it, and
 * editing alt text here would not change the copy already inside a published
 * document. This is the audit view (who uploaded what, is it credited, is it
 * still used), not a second editor.
 */
export default async function MediaLibraryPage() {
  await requireAdminSession()
  const assets = await listMediaAssets({ limit: 120 })

  if (assets === null) {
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

  return (
    <main className="p-6">
      <h1 className="font-display text-xl font-semibold">Media library</h1>
      <p className="mt-1 text-sm text-muted-foreground">
        {assets.length === 0 ? "No uploads recorded yet." : `${assets.length} most recent uploads.`}
      </p>

      {assets.length === 0 ? null : (
        <ul className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {assets.map((asset) => (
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
                <p className="text-muted-foreground">
                  {asset.width && asset.height ? `${asset.width}x${asset.height}` : "size unknown"}
                  {asset.bytes ? ` - ${Math.round(asset.bytes / 1024)} KB` : ""}
                </p>
                <p className="text-muted-foreground">
                  {asset.contributorId ? `Contributor ${asset.contributorId}` : (asset.adminEmail ?? "Unknown uploader")}
                </p>
                <p className="text-muted-foreground">{formatDate(asset.createdAt)}</p>
                <p className={asset.credit ? "text-muted-foreground" : "font-medium text-amber-600"}>
                  {asset.credit ? `Credit: ${asset.credit}` : "No credit recorded"}
                </p>
                <p className={asset.alt ? "text-muted-foreground" : "font-medium text-amber-600"}>
                  {asset.alt ? "Alt text recorded" : "No alt text recorded"}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </main>
  )
}
