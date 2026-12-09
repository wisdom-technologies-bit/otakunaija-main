"use client"

import { useActionState, useMemo, useState } from "react"
import { saveEntityAction, type EntityActionState } from "@/app/actions/entities"
import { ENTITY_TYPES, ENTITY_TYPE_LABELS, type Entity, type EntityFacts } from "@/lib/entities/types"
import { templateFor } from "@/lib/studio/infobox-templates"

/**
 * Create or edit one entity. The same component for both, because the fields are
 * the same; only the action's `id` differs.
 *
 * Facts are edited through the per-type template rather than as raw JSON, so an
 * editor cannot invent a field the reader will not render. Extras that arrived
 * from AniList are shown read-only at the bottom instead of being dropped.
 */
export function EntityForm({ entity, seriesOptions }: { entity?: Entity | null; seriesOptions: { id: number; title: string }[] }) {
  const [state, formAction, pending] = useActionState<EntityActionState | null, FormData>(saveEntityAction, null)
  const [type, setType] = useState(entity?.type ?? "anime")
  const [facts, setFacts] = useState<Record<string, string>>(() => stringifyFacts(entity?.facts ?? {}))
  const fields = useMemo(() => templateFor(type), [type])

  const known = new Set(fields.map((field) => field.key))
  const extras = Object.entries(entity?.facts ?? {}).filter(([key]) => !known.has(key))

  function setFact(key: string, value: string) {
    setFacts((current) => ({ ...current, [key]: value }))
  }

  function factsJson(): string {
    const out: EntityFacts = {}
    for (const [key, raw] of Object.entries(facts)) {
      const value = raw.trim()
      if (!value) continue
      out[key] = value
    }
    for (const [key, value] of extras) out[key] = value
    return JSON.stringify(out)
  }

  return (
    <form action={formAction} className="space-y-4">
      {entity ? <input type="hidden" name="id" value={entity.id} /> : null}
      <input type="hidden" name="facts" value={factsJson()} />

      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs font-medium">Type</span>
          <select
            name="type"
            value={type}
            onChange={(event) => setType(event.target.value as typeof type)}
            disabled={Boolean(entity)}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm disabled:opacity-60"
          >
            {ENTITY_TYPES.map((value) => (
              <option key={value} value={value}>
                {ENTITY_TYPE_LABELS[value]}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className="text-xs font-medium">Name</span>
          <input
            name="name"
            required
            defaultValue={entity?.name ?? ""}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium">Native name</span>
          <input
            name="nativeName"
            defaultValue={entity?.nativeName ?? ""}
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
          />
        </label>
        <label className="block">
          <span className="text-xs font-medium">Slug</span>
          <input
            name="slug"
            defaultValue={entity?.slug ?? ""}
            placeholder="left empty, made from the name"
            className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs"
          />
        </label>
      </div>

      <label className="block">
        <span className="text-xs font-medium">Aliases (comma separated, max 10)</span>
        <input
          name="aliases"
          defaultValue={(entity?.aliases ?? []).join(", ")}
          className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
        />
      </label>

      <label className="block">
        <span className="text-xs font-medium">Summary (max 300 characters, written by a human)</span>
        <textarea
          name="summary"
          maxLength={300}
          rows={3}
          defaultValue={entity?.summary ?? ""}
          className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
        />
      </label>

      <label className="block">
        <span className="text-xs font-medium">Longer description (optional, Markdown)</span>
        <textarea
          name="bodyMd"
          rows={5}
          defaultValue={entity?.bodyMd ?? ""}
          className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
        />
      </label>

      <fieldset className="rounded-lg border border-border p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Image</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="block sm:col-span-2">
            <span className="text-xs font-medium">Image URL</span>
            <input
              name="imageUrl"
              defaultValue={entity?.imageUrl ?? ""}
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 font-mono text-xs"
            />
          </label>
          <input type="hidden" name="imagePublicId" value={entity?.imagePublicId ?? ""} />
          <label className="block">
            <span className="text-xs font-medium">Alt text (required with an image)</span>
            <input
              name="imageAlt"
              defaultValue={entity?.imageAlt ?? ""}
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            />
          </label>
          <label className="block">
            <span className="text-xs font-medium">Credit (required with an image)</span>
            <input
              name="imageCredit"
              defaultValue={entity?.imageCredit ?? ""}
              className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
            />
          </label>
        </div>
      </fieldset>

      <fieldset className="rounded-lg border border-border p-3">
        <legend className="px-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          Infobox facts ({ENTITY_TYPE_LABELS[type]})
        </legend>
        <div className="grid gap-3 sm:grid-cols-2">
          {fields.map((field) => (
            <label key={field.key} className="block">
              <span className="text-xs font-medium">{field.label}</span>
              <input
                value={facts[field.key] ?? ""}
                onChange={(event) => setFact(field.key, event.target.value)}
                inputMode={field.kind === "number" ? "numeric" : undefined}
                placeholder={field.hint ?? (field.kind === "entities" ? "names, comma separated" : "")}
                className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
              />
            </label>
          ))}
        </div>
        {extras.length > 0 ? (
          <p className="mt-3 text-[11px] text-muted-foreground">
            Also stored: {extras.map(([key]) => key).join(", ")} (imported; shown on the page).
          </p>
        ) : null}
      </fieldset>

      <label className="block">
        <span className="text-xs font-medium">Linked series (optional)</span>
        <select
          name="siteSeriesId"
          defaultValue={entity?.siteSeriesId ? String(entity.siteSeriesId) : ""}
          className="mt-1 w-full rounded-md border border-border bg-background px-2 py-1.5 text-sm"
        >
          <option value="">Not linked</option>
          {seriesOptions.map((series) => (
            <option key={series.id} value={series.id}>
              {series.title}
            </option>
          ))}
        </select>
      </label>

      <div className="flex items-center gap-3">
        <button
          type="submit"
          disabled={pending}
          className="studio-tap rounded-md bg-primary px-3 py-2 text-sm font-semibold text-primary-foreground disabled:opacity-50"
        >
          {pending ? "Saving…" : entity ? "Save entity" : "Create entity"}
        </button>
        {state ? (
          <p role="status" className={`text-sm ${state.ok ? "text-emerald-600 dark:text-emerald-400" : "text-destructive"}`}>
            {state.message}
          </p>
        ) : null}
      </div>
    </form>
  )
}

function stringifyFacts(facts: EntityFacts): Record<string, string> {
  const out: Record<string, string> = {}
  for (const [key, value] of Object.entries(facts)) {
    if (typeof value === "string" || typeof value === "number") out[key] = String(value)
    else if (value && typeof value === "object" && "label" in value) out[key] = String(value.label)
    else if (value && typeof value === "object" && "items" in value) {
      out[key] = value.items.map((item) => item.label).join(", ")
    }
  }
  return out
}
