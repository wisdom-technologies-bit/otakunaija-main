import type { Broadcast } from "@/lib/contributors/broadcasts"

/**
 * The writer's copy of the editor's note.
 *
 * A plain server component: the note is data, so it needs no JavaScript. The
 * levels change colour and wording, not the shape, and nothing here is
 * dismissible, because a note an editor sent is meant to be read before the
 * next submission.
 */
export function BroadcastBanner({ broadcasts }: { broadcasts: Broadcast[] }) {
  if (broadcasts.length === 0) return null

  return (
    <div className="space-y-2">
      {broadcasts.map((broadcast) => (
        <aside
          key={broadcast.id}
          role={broadcast.level === "urgent" ? "alert" : "status"}
          className={`rounded-xl border p-3 ${
            broadcast.level === "urgent"
              ? "border-red-500/40 bg-red-500/10"
              : broadcast.level === "notice"
                ? "border-amber-500/40 bg-amber-500/10"
                : "border-sky-500/40 bg-sky-500/10"
          }`}
        >
          <div className="flex flex-wrap items-baseline gap-x-2">
            <p className="text-sm font-semibold">{broadcast.title}</p>
            <p className="text-xs text-muted-foreground">
              from the editors ·{" "}
              {new Date(broadcast.createdAt).toLocaleDateString("en-GB", { dateStyle: "medium" })}
              {broadcast.expiresAt
                ? ` · until ${new Date(broadcast.expiresAt).toLocaleDateString("en-GB", { dateStyle: "medium" })}`
                : ""}
            </p>
          </div>
          {broadcast.bodyMd ? <p className="mt-1 whitespace-pre-line text-sm text-muted-foreground">{broadcast.bodyMd}</p> : null}
        </aside>
      ))}
    </div>
  )
}
