import Link from "next/link"
import type { Entity, EntityType } from "@/lib/entities/types"
import { ENTITY_TYPE_LABELS } from "@/lib/entities/types"
import { labelForFact, templateFor } from "@/lib/studio/infobox-templates"

/**
 * The entity infobox.
 *
 * One component for the reader's sticky rail and for the article block, so a
 * fact reads the same wherever it appears. `<aside>` with a heading and a real
 * definition list, which is what a screen reader can navigate.
 */
export function EntityInfobox({
  entity,
  variant = "rail",
  heading,
}: {
  entity: Entity
  variant?: "rail" | "inline"
  heading?: string
}) {
  const rows = factRows(entity)
  if (rows.length === 0 && !entity.imageUrl) return null

  return (
    <aside
      aria-labelledby={`infobox-${entity.id}`}
      className={
        variant === "rail"
          ? "rounded-xl border border-border bg-card/60 p-4"
          : "rounded-xl border border-border bg-card/60 p-4 sm:p-5"
      }
    >
      <h2 id={`infobox-${entity.id}`} className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
        {heading ?? entity.name}
      </h2>

      {entity.imageUrl ? (
        <div className="mt-3 overflow-hidden rounded-lg bg-muted">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={entity.imageUrl}
            alt={entity.imageAlt ?? entity.name}
            width={480}
            height={640}
            loading="lazy"
            className="h-auto w-full object-cover"
          />
          {entity.imageCredit ? (
            <p className="px-2 py-1 text-[10px] text-muted-foreground">Image: {entity.imageCredit}</p>
          ) : null}
        </div>
      ) : null}

      {rows.length > 0 ? (
        <dl className="mt-3 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1.5 text-sm">
          {rows.map((row) => (
            <div key={row.key} className="contents">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="min-w-0">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}

      <p className="mt-3 text-[11px] text-muted-foreground">
        <Link href={`/topics/${entity.type}/${entity.slug}`} className="underline">
          More about {entity.name}
        </Link>
      </p>
    </aside>
  )
}

export type FactRow = { key: string; label: string; value: React.ReactNode }

/** Turns stored facts into display rows, in template order, extras last. */
export function factRows(entity: Entity): FactRow[] {
  const template = templateFor(entity.type)
  const rows: FactRow[] = []
  const seen = new Set<string>()

  for (const field of template) {
    const raw = entity.facts[field.key]
    const rendered = renderFact(raw)
    if (rendered === null) continue
    seen.add(field.key)
    rows.push({ key: field.key, label: field.label, value: rendered })
  }

  for (const [key, raw] of Object.entries(entity.facts)) {
    if (seen.has(key)) continue
    if (key.startsWith("suggestion_")) continue
    const rendered = renderFact(raw)
    if (rendered === null) continue
    rows.push({ key, label: labelForFact(entity.type, key), value: rendered })
  }

  return rows.slice(0, 14)
}

function renderFact(raw: unknown): React.ReactNode {
  if (raw == null) return null
  if (typeof raw === "string") return raw.trim() ? raw : null
  if (typeof raw === "number") return String(raw)
  if (Array.isArray(raw)) {
    const parts = raw.map((item) => (typeof item === "string" ? item : "")).filter(Boolean)
    return parts.length ? parts.join(", ") : null
  }
  if (typeof raw === "object") {
    const value = raw as Record<string, unknown>
    if (typeof value.label === "string" && typeof value.href === "string") {
      // Links are rendered as text on purpose: a fact must never introduce a
      // URL a reader can be sent to that the sanitiser has not seen.
      return value.label
    }
    if (Array.isArray(value.items)) {
      const labels = value.items
        .map((item) => (item && typeof item === "object" ? String((item as { label?: string }).label ?? "") : ""))
        .filter(Boolean)
      return labels.length ? labels.join(", ") : null
    }
    if (typeof value.label === "string") return value.label
  }
  return null
}

/** The type badge used on entity pages and cards. */
export function EntityTypeBadge({ type }: { type: EntityType }) {
  return (
    <span className="rounded-full border border-border bg-muted px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
      {ENTITY_TYPE_LABELS[type]}
    </span>
  )
}
