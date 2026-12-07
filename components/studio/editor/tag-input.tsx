"use client"

/**
 * Tag chips.
 *
 * Type a tag and press Enter or comma to add it; Backspace on an empty input
 * removes the last one; suggestions come from tags already used on the site.
 * Everything is a real button so a keyboard or screen reader can remove a chip
 * without discovering a hidden interaction.
 */

import { useId, useMemo, useRef, useState } from "react"
import { X } from "lucide-react"
import { MAX_CONTRIBUTOR_TAGS, normaliseTag, normaliseTags } from "@/lib/studio/tags"

export function TagInput({
  value,
  onChange,
  suggestions = [],
  max = MAX_CONTRIBUTOR_TAGS,
  disabled,
  label = "Tags",
  hint,
}: {
  value: string[]
  onChange: (next: string[]) => void
  suggestions?: string[]
  max?: number
  disabled?: boolean
  label?: string
  hint?: string
}) {
  const [draft, setDraft] = useState("")
  const [focused, setFocused] = useState(false)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const listId = useId()

  const matches = useMemo(() => {
    const query = normaliseTag(draft).toLowerCase()
    const taken = new Set(value.map((tag) => tag.toLowerCase()))
    return suggestions
      .filter((tag) => !taken.has(tag.toLowerCase()))
      .filter((tag) => (query ? tag.toLowerCase().includes(query) : true))
      .slice(0, 6)
  }, [draft, suggestions, value])

  function add(raw: string) {
    const next = normaliseTags([...value, raw], max)
    onChange(next)
    setDraft("")
  }

  const atLimit = value.length >= max

  return (
    <div>
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-xs font-medium">{label}</span>
        <span className="text-[11px] text-muted-foreground">
          {value.length}/{max}
        </span>
      </div>

      <div
        className="mt-1 flex min-h-10 flex-wrap items-center gap-1.5 rounded-md border border-border bg-card/40 px-2 py-1.5"
        onClick={() => inputRef.current?.focus()}
      >
        {value.map((tag) => (
          <span
            key={tag}
            className="inline-flex items-center gap-1 rounded-full bg-primary/12 px-2 py-0.5 text-xs font-medium text-primary"
          >
            #{tag}
            <button
              type="button"
              onClick={(event) => {
                event.stopPropagation()
                onChange(value.filter((item) => item !== tag))
              }}
              disabled={disabled}
              aria-label={`Remove tag ${tag}`}
              className="grid h-4 w-4 place-items-center rounded-full hover:bg-primary/20"
            >
              <X className="h-3 w-3" aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          ref={inputRef}
          value={draft}
          disabled={disabled || atLimit}
          role="combobox"
          aria-expanded={focused && matches.length > 0}
          aria-controls={listId}
          aria-autocomplete="list"
          aria-label={label}
          placeholder={atLimit ? "Tag limit reached" : "Add a tag, then Enter"}
          onChange={(event) => {
            const next = event.target.value
            // Comma or newline commits the tag immediately.
            if (/[,\n]/.test(next)) {
              add(next)
              return
            }
            setDraft(next)
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") {
              event.preventDefault()
              if (draft.trim()) add(draft)
              return
            }
            if (event.key === "Backspace" && draft === "" && value.length > 0) {
              onChange(value.slice(0, -1))
            }
            if (event.key === "Escape") setDraft("")
          }}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 120)}
          className="min-w-24 flex-1 border-0 bg-transparent px-1 py-0.5 text-sm outline-none placeholder:text-muted-foreground"
        />
      </div>

      {focused && matches.length > 0 ? (
        <ul id={listId} role="listbox" aria-label="Suggested tags" className="mt-1 flex flex-wrap gap-1">
          {matches.map((tag) => (
            <li key={tag} role="option" aria-selected={false}>
              <button
                type="button"
                onMouseDown={(event) => event.preventDefault()}
                onClick={() => add(tag)}
                className="rounded-full border border-border px-2 py-0.5 text-xs text-foreground/75 hover:bg-muted"
              >
                {tag}
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      {hint ? <p className="mt-1 text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  )
}
