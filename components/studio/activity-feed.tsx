import Link from "next/link"
import { formatRelativeTime } from "@/lib/post-meta"
import type { OverviewData } from "@/lib/studio/queries"

const ACTION_LABEL: Record<string, string> = {
  created: "Draft started",
  saved: "Draft saved",
  submitted: "Sent for review",
  approved: "Approved and published",
  rejected: "Not accepted",
  changes_requested: "Changes requested",
  withdrawn: "Withdrawn",
  admin_edit: "Edited by an editor",
  restored: "Restored from history",
  unpublished: "Unpublished",
}

export function ActivityFeed({ activity }: { activity: OverviewData["activity"] }) {
  if (activity.length === 0) {
    return <p className="studio-card p-4 text-sm text-muted-foreground">Nothing has happened yet.</p>
  }
  return (
    <ol className="studio-card divide-y divide-border">
      {activity.map((event) => (
        <li key={event.id} className="flex items-start gap-3 px-4 py-3">
          <span className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
          <div className="min-w-0 flex-1">
            <p className="text-sm">
              <span className="font-medium">{ACTION_LABEL[event.action] ?? event.action}</span>{" "}
              <Link
                href={`/contributor/articles/${event.submissionId}/edit`}
                className="text-foreground/75 underline-offset-2 hover:text-primary hover:underline"
              >
                {event.title || "Untitled draft"}
              </Link>
            </p>
            <p className="text-[11px] text-muted-foreground">
              {event.actorType === "admin" ? "Editor" : event.actorType === "system" ? "System" : "You"} ·{" "}
              {formatRelativeTime(event.createdAt)}
            </p>
          </div>
        </li>
      ))}
    </ol>
  )
}
