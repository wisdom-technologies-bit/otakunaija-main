import Link from "next/link"
import { ENTITY_TYPE_LABELS } from "@/lib/entities/types"

/**
 * "Mentioned in this article" (prompt 54 Part 2.1).
 *
 * One component, two homes: under the infobox in the desktop rail, and after the
 * body on a phone. The page decides which container renders it, so there is no
 * duplicated markup in the DOM and no CSS-only copy for a screen reader to read
 * twice.
 */
export type MentionedEntity = { id: number; name: string; slug: string; type: keyof typeof ENTITY_TYPE_LABELS }

export function MentionedList({ entities, compact = false }: { entities: MentionedEntity[]; compact?: boolean }) {
  if (entities.length === 0) return null

  if (compact) {
    return (
      <section aria-labelledby="mentioned-rail" className="mt-6">
        <h2 id="mentioned-rail" className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
          Mentioned in this article
        </h2>
        <ul className="mt-2 space-y-1.5 text-sm">
          {entities.map((entity) => (
            <li key={entity.id}>
              <Link href={`/topics/${entity.type}/${entity.slug}`} className="hover:text-primary hover:underline">
                {entity.name}
                <span className="ml-1 text-[11px] text-muted-foreground">{ENTITY_TYPE_LABELS[entity.type]}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    )
  }

  return (
    <section aria-labelledby="mentioned-heading" className="mt-10 rounded-xl border border-border bg-card/40 p-4">
      <h2
        id="mentioned-heading"
        className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70"
      >
        Mentioned in this article
      </h2>
      <ul className="mt-3 flex flex-wrap gap-2">
        {entities.map((entity) => (
          <li key={entity.id}>
            <Link
              href={`/topics/${entity.type}/${entity.slug}`}
              className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1 text-sm hover:bg-muted"
            >
              <span className="text-xs text-muted-foreground">{ENTITY_TYPE_LABELS[entity.type]}</span>
              {entity.name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  )
}
