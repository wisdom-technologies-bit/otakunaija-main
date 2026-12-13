import { AlertCircle, Info, PencilLine, RefreshCw, Undo2 } from "lucide-react"
import type { PostUpdate, UpdateKind } from "@/lib/studio/corrections"

/**
 * The correction and update box at the top of the article.
 *
 * Prompt 54 Part 3.2. Newest first with pinned entries above, each labelled with
 * its kind, an icon AND the word: the kind is never carried by colour alone.
 * More than three entries collapse behind a details/summary so the box cannot
 * push the article off the screen.
 */

const KIND_META: Record<UpdateKind, { label: string; Icon: typeof Info; tone: string }> = {
  update: { label: "Update", Icon: RefreshCw, tone: "border-sky-500/40 bg-sky-500/5 text-sky-700 dark:text-sky-300" },
  correction: {
    label: "Correction",
    Icon: AlertCircle,
    tone: "border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  },
  clarification: {
    label: "Clarification",
    Icon: Info,
    tone: "border-border bg-muted/50 text-muted-foreground",
  },
  retraction_note: {
    label: "Retraction note",
    Icon: Undo2,
    tone: "border-destructive/40 bg-destructive/5 text-destructive",
  },
}

const DATE_FORMAT = new Intl.DateTimeFormat("en-NG", {
  day: "numeric",
  month: "short",
  year: "numeric",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Africa/Lagos",
})

function paragraphs(update: PostUpdate): string[] {
  if (update.bodyText) return update.bodyText.split(/\n{2,}/).filter(Boolean)
  return []
}

function Entry({ update }: { update: PostUpdate }) {
  const meta = KIND_META[update.kind]
  const { Icon } = meta
  return (
    <li className={`rounded-lg border p-3 ${meta.tone}`}>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
        <span className="inline-flex items-center gap-1 font-semibold uppercase tracking-wide">
          <Icon aria-hidden="true" className="h-3.5 w-3.5" />
          {meta.label}
        </span>
        {update.pinned ? (
          <span className="rounded-full border border-current px-1.5 py-0.5 text-[10px] font-semibold uppercase">
            Pinned
          </span>
        ) : null}
        <time dateTime={update.createdAt.toISOString()} className="tabular-nums opacity-80">
          {DATE_FORMAT.format(update.createdAt)}
        </time>
        {update.editedAt ? <span className="opacity-70">(edited)</span> : null}
      </div>
      {update.summary ? <p className="mt-1.5 text-sm font-medium">{update.summary}</p> : null}
      {paragraphs(update).length > 0 ? (
        <div className="mt-1 space-y-1.5 text-sm leading-relaxed">
          {paragraphs(update).map((text, index) => (
            <p key={index}>{text}</p>
          ))}
        </div>
      ) : null}
    </li>
  )
}

export function PostUpdates({ updates }: { updates: PostUpdate[] }) {
  if (updates.length === 0) return null

  const visible = updates.length > 3 ? updates.slice(0, 3) : updates
  const rest = updates.length > 3 ? updates.slice(3) : []
  const hasCorrection = updates.some((u) => u.kind === "correction" || u.kind === "retraction_note")

  return (
    <section
      id="updates"
      aria-labelledby="updates-heading"
      data-print="keep"
      className="mt-8 rounded-xl border border-border bg-card p-4"
    >
      <h2 id="updates-heading" className="flex items-center gap-2 font-display text-sm font-bold uppercase tracking-wider">
        <PencilLine aria-hidden="true" className="h-4 w-4 text-primary" />
        {hasCorrection ? "Corrections and updates" : "Live updates"}
      </h2>
      <ol className="mt-3 space-y-2">
        {visible.map((update) => (
          <Entry key={update.id} update={update} />
        ))}
      </ol>
      {rest.length > 0 ? (
        <details className="mt-2 group">
          <summary className="cursor-pointer text-xs font-semibold text-primary underline underline-offset-4">
            Show {rest.length} earlier {rest.length === 1 ? "entry" : "entries"}
          </summary>
          <ol className="mt-2 space-y-2">
            {rest.map((update) => (
              <Entry key={update.id} update={update} />
            ))}
          </ol>
        </details>
      ) : null}
    </section>
  )
}
