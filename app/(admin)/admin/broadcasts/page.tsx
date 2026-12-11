import { AlertTriangle } from "lucide-react"
import { requireAdminSession } from "@/lib/contributors/session"
import { allBroadcasts } from "@/lib/contributors/broadcasts"
import { BroadcastsManager } from "@/components/admin/broadcasts-manager"

export const metadata = { title: "Writer broadcasts" }
export const dynamic = "force-dynamic"

export default async function BroadcastsPage() {
  await requireAdminSession()
  const rows = await allBroadcasts()

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display text-2xl font-bold md:text-3xl">Writer broadcasts</h1>
        <p className="text-sm text-muted-foreground">
          A note to everyone who writes for the site, shown at the top of the contributor dashboard. Internal only.
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="flex gap-3 rounded-xl border border-border bg-muted/40 p-4 text-sm">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" />
          <p className="text-muted-foreground">
            Nothing has been sent yet. If this table is missing, run{" "}
            <code className="rounded bg-secondary px-1.5 py-0.5">docs/sql/entities-53.sql</code> once.
          </p>
        </div>
      ) : null}

      <BroadcastsManager initial={rows} />
    </div>
  )
}
