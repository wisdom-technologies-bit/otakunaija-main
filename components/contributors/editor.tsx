"use client"

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react"
import dynamic from "next/dynamic"
import { useRouter } from "next/navigation"
import {
  Bold,
  CheckCircle2,
  Circle,
  ImagePlus,
  Italic,
  Link2,
  List,
  Loader2,
  Minus,
  Quote,
  Send,
  Upload,
} from "lucide-react"
import { buildChecklist } from "@/lib/contributors/checklist"
import { AUTOSAVE_INTERVAL_MS, TAGS_MAX, TITLE_MAX } from "@/lib/contributors/constants"
import type { SubmissionRow } from "@/lib/contributors/repo"
import { saveDraftAction, submitForReviewAction, withdrawSubmissionAction, type DraftState } from "@/app/actions/submissions"
import { cn } from "@/lib/utils"

// The renderer is the heaviest part of this screen; it is code-split and only
// fetched when the contributor opens the preview.
const ContributorMarkdown = dynamic(
  () => import("@/components/contributors/contributor-markdown").then((mod) => mod.ContributorMarkdown),
  {
    ssr: false,
    loading: () => <p className="text-sm text-muted-foreground">Loading preview…</p>,
  },
)

type Draft = {
  title: string
  excerpt: string
  category: string
  tags: string
  coverImage: string
  coverCredit: string
  contentMd: string
  sources: { url: string; label: string }[]
}

const LOCAL_KEY = (id: number) => `otakunaija:contributor:draft:${id}`

function splitTags(raw: string): string[] {
  return raw
    .split(",")
    .map((tag) => tag.trim().toLowerCase())
    .filter(Boolean)
    .slice(0, TAGS_MAX)
}

function suggestExcerpt(body: string): string {
  const firstParagraph = body
    .split(/\n{2,}/)
    .map((block) => block.replace(/^#+\s*/, "").replace(/[*_`>#-]/g, "").trim())
    .find((block) => block.split(/\s+/).filter(Boolean).length >= 15)
  if (!firstParagraph) return ""
  return firstParagraph.slice(0, 200)
}

export function SubmissionEditor({
  submission,
  categories,
  imageHosts,
  siteHost,
  readOnly,
}: {
  submission: SubmissionRow
  categories: readonly string[]
  imageHosts: string[]
  siteHost: string
  readOnly: boolean
}) {
  const router = useRouter()
  const [draft, setDraft] = useState<Draft>({
    title: submission.title ?? "",
    excerpt: submission.excerpt ?? "",
    category: submission.category ?? "",
    tags: (submission.tags ?? []).join(", "),
    coverImage: submission.cover_image ?? "",
    coverCredit: submission.cover_credit ?? "",
    contentMd: submission.content_md ?? "",
    sources: submission.sources ?? [{ url: "", label: "" }],
  })
  const [savedState, setSavedState] = useState<"idle" | "saving" | "saved" | "local" | "error">("idle")
  const [savedAt, setSavedAt] = useState<number | null>(null)
  const [showPreview, setShowPreview] = useState(false)
  const [uploading, setUploading] = useState<null | "cover" | "inline">(null)
  const [submitState, setSubmitState] = useState<DraftState | null>(null)
  const [isPending, startTransition] = useTransition()
  const [offlineDraft, setOfflineDraft] = useState<Draft | null>(null)

  const bodyRef = useRef<HTMLTextAreaElement>(null)
  const coverInputRef = useRef<HTMLInputElement>(null)
  const inlineInputRef = useRef<HTMLInputElement>(null)
  const lastSavedPayload = useRef<string>(JSON.stringify(draft))

  const tags = splitTags(draft.tags)
  const payload = useMemo(
    () => ({
      title: draft.title,
      excerpt: draft.excerpt,
      category: draft.category,
      tags,
      coverImage: draft.coverImage,
      coverCredit: draft.coverCredit,
      contentMd: draft.contentMd,
      sources: draft.sources.filter((source) => source.url.trim() || source.label.trim()),
    }),
    [draft, tags],
  )

  const checklist = useMemo(
    () =>
      buildChecklist({
        ...payload,
        categoryIsNews: payload.category === "News",
        siteHost,
        imageHosts,
      }),
    [payload, siteHost, imageHosts],
  )

  // Restore a local copy if the browser has one newer than the server row.
  useEffect(() => {
    if (readOnly) return
    try {
      const raw = window.localStorage.getItem(LOCAL_KEY(submission.id))
      if (!raw) return
      const parsed = JSON.parse(raw) as { savedAt: number; draft: Draft }
      if (parsed?.savedAt && parsed.savedAt > new Date(submission.updated_at).getTime()) {
        setOfflineDraft(parsed.draft)
      }
    } catch {
      // A corrupt local copy is not worth an error message.
    }
  }, [readOnly, submission.id, submission.updated_at])

  const persist = useCallback(
    async (next: Draft, mode: "auto" | "manual") => {
      if (readOnly) return
      const body = {
        title: next.title,
        excerpt: next.excerpt,
        category: next.category,
        tags: splitTags(next.tags),
        coverImage: next.coverImage,
        coverCredit: next.coverCredit,
        contentMd: next.contentMd,
        sources: next.sources.filter((source) => source.url.trim() || source.label.trim()),
      }
      const serialised = JSON.stringify(body)
      if (mode === "auto" && serialised === lastSavedPayload.current) return

      setSavedState("saving")
      try {
        const result = await saveDraftAction(submission.id, body)
        if (result.ok) {
          lastSavedPayload.current = serialised
          setSavedState("saved")
          setSavedAt(result.savedAt ?? Date.now())
          window.localStorage.removeItem(LOCAL_KEY(submission.id))
        } else {
          setSavedState("error")
        }
      } catch {
        // Offline: keep the work on the device and say so plainly.
        try {
          window.localStorage.setItem(
            LOCAL_KEY(submission.id),
            JSON.stringify({ savedAt: Date.now(), draft: next }),
          )
        } catch {
          // Storage full or blocked; nothing else we can do.
        }
        setSavedState("local")
      }
    },
    [readOnly, submission.id],
  )

  // Autosave on a timer, and once more when the tab is hidden or closed.
  useEffect(() => {
    if (readOnly) return
    const interval = window.setInterval(() => {
      void persist(draft, "auto")
    }, AUTOSAVE_INTERVAL_MS)
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void persist(draft, "auto")
    }
    document.addEventListener("visibilitychange", onVisibility)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener("visibilitychange", onVisibility)
    }
  }, [draft, persist, readOnly])

  const update = (patch: Partial<Draft>) => {
    setDraft((current) => {
      const next = { ...current, ...patch }
      // Auto-suggest the excerpt from the first real paragraph, but never
      // overwrite words the contributor typed.
      if (patch.contentMd !== undefined && current.excerpt.trim() === "") {
        const suggestion = suggestExcerpt(next.contentMd)
        if (suggestion) next.excerpt = suggestion
      }
      return next
    })
  }

  // --- toolbar -------------------------------------------------------------
  const applyToBody = (transform: (value: string, start: number, end: number) => { value: string; caret: number }) => {
    const element = bodyRef.current
    if (!element) return
    const start = element.selectionStart
    const end = element.selectionEnd
    const result = transform(draft.contentMd, start, end)
    update({ contentMd: result.value })
    requestAnimationFrame(() => {
      element.focus()
      element.setSelectionRange(result.caret, result.caret)
    })
  }

  const wrap = (before: string, after = before, placeholder = "text") =>
    applyToBody((value, start, end) => {
      const selected = value.slice(start, end) || placeholder
      const next = `${value.slice(0, start)}${before}${selected}${after}${value.slice(end)}`
      return { value: next, caret: start + before.length + selected.length }
    })

  const prefixLines = (prefix: string) =>
    applyToBody((value, start, end) => {
      const lineStart = value.lastIndexOf("\n", start - 1) + 1
      const block = value.slice(lineStart, end)
      const next = `${value.slice(0, lineStart)}${block
        .split("\n")
        .map((line) => `${prefix}${line}`)
        .join("\n")}${value.slice(end)}`
      return { value: next, caret: next.length }
    })

  const insertAtCursor = (text: string) =>
    applyToBody((value, start, end) => ({
      value: `${value.slice(0, start)}${text}${value.slice(end)}`,
      caret: start + text.length,
    }))

  // --- uploads -------------------------------------------------------------
  const uploadImage = async (file: File, kind: "cover" | "inline") => {
    setUploading(kind)
    try {
      const body = new FormData()
      body.set("file", file)
      body.set("kind", kind)
      const response = await fetch("/api/contributor/upload", { method: "POST", body })
      const result = (await response.json().catch(() => null)) as { ok?: boolean; url?: string; error?: string } | null
      if (response.ok && result?.ok && result.url) {
        if (kind === "cover") update({ coverImage: result.url })
        else insertAtCursor(`\n\n![image](${result.url})\n\n`)
      } else {
        setSubmitState({ ok: false, message: result?.error ?? "Upload failed." })
      }
    } catch {
      setSubmitState({ ok: false, message: "Upload failed. Check your connection." })
    } finally {
      setUploading(null)
    }
  }

  // --- submit / withdraw ---------------------------------------------------
  const submit = () => {
    startTransition(async () => {
      const result = await submitForReviewAction(submission.id, payload)
      setSubmitState(result)
      if (result.ok) {
        router.refresh()
      }
    })
  }

  const saveLabel =
    savedState === "saving"
      ? "Saving…"
      : savedState === "saved"
        ? `Saved${savedAt ? ` ${new Date(savedAt).toLocaleTimeString()}` : ""}`
        : savedState === "local"
          ? "Saved on this device (offline)"
          : savedState === "error"
            ? "Could not save"
            : "Not saved yet"

  return (
    <div className="space-y-6">
      {offlineDraft ? (
        <div className="rounded-lg border border-orange-500/40 bg-orange-500/10 px-3 py-2 text-sm">
          <p className="text-orange-700 dark:text-orange-300">
            This device has a newer copy of this draft than the server.
          </p>
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              className="rounded-md bg-orange-600 px-2.5 py-1 text-xs font-semibold text-white"
              onClick={() => {
                setDraft(offlineDraft)
                setOfflineDraft(null)
                void persist(offlineDraft, "manual")
              }}
            >
              Use the device copy
            </button>
            <button
              type="button"
              className="rounded-md border border-border px-2.5 py-1 text-xs font-medium"
              onClick={() => setOfflineDraft(null)}
            >
              Keep the server copy
            </button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-muted-foreground" aria-live="polite">
          {readOnly ? "Read-only while an editor reviews this." : saveLabel}
        </p>
        <p className="text-xs text-muted-foreground">{checklist.wordCount} words</p>
      </div>

      <div>
        <label htmlFor="title" className="block text-sm font-medium">
          Title
        </label>
        <input
          id="title"
          value={draft.title}
          onChange={(event) => update({ title: event.target.value })}
          maxLength={TITLE_MAX}
          readOnly={readOnly}
          placeholder="Say what happened"
          className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2.5 text-base font-semibold outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="category" className="block text-sm font-medium">
            Category
          </label>
          <select
            id="category"
            value={draft.category}
            onChange={(event) => update({ category: event.target.value })}
            disabled={readOnly}
            className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          >
            <option value="">Choose a category</option>
            {categories.map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tags" className="block text-sm font-medium">
            Tags (up to {TAGS_MAX}, comma separated)
          </label>
          <input
            id="tags"
            value={draft.tags}
            onChange={(event) => update({ tags: event.target.value })}
            readOnly={readOnly}
            placeholder="jujutsu kaisen, shonen"
            className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div>
        <label htmlFor="excerpt" className="block text-sm font-medium">
          Excerpt ({draft.excerpt.trim().length}/200)
        </label>
        <textarea
          id="excerpt"
          value={draft.excerpt}
          onChange={(event) => update({ excerpt: event.target.value.slice(0, 200) })}
          rows={2}
          readOnly={readOnly}
          className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
        />
      </div>

      <div className="grid gap-4 sm:grid-cols-[8rem_1fr]">
        <div>
          <span className="block text-sm font-medium">Cover</span>
          <button
            type="button"
            onClick={() => coverInputRef.current?.click()}
            disabled={readOnly || uploading !== null}
            className="mt-1.5 flex h-24 w-full items-center justify-center overflow-hidden rounded-lg border border-dashed border-border bg-muted text-xs text-muted-foreground disabled:opacity-60"
          >
            {draft.coverImage ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={draft.coverImage} alt="" className="h-full w-full object-cover" />
            ) : uploading === "cover" ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <span className="flex flex-col items-center gap-1">
                <Upload className="h-4 w-4" aria-hidden="true" /> Upload
              </span>
            )}
          </button>
          <input
            ref={coverInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(event) => {
              const file = event.target.files?.[0]
              if (file) void uploadImage(file, "cover")
            }}
          />
        </div>
        <div>
          <label htmlFor="coverCredit" className="block text-sm font-medium">
            Cover credit (required)
          </label>
          <input
            id="coverCredit"
            value={draft.coverCredit}
            onChange={(event) => update({ coverCredit: event.target.value })}
            readOnly={readOnly}
            placeholder="Art: Studio Name / Publisher"
            className="mt-1.5 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </div>
      </div>

      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label htmlFor="body" className="text-sm font-medium">
            Article
          </label>
          <div className="flex flex-wrap items-center gap-1">
            <ToolbarButton label="Bold" onClick={() => wrap("**")} disabled={readOnly}>
              <Bold className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Italic" onClick={() => wrap("_")} disabled={readOnly}>
              <Italic className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Heading 2" onClick={() => prefixLines("## ")} disabled={readOnly}>
              <span className="text-xs font-bold">H2</span>
            </ToolbarButton>
            <ToolbarButton label="Heading 3" onClick={() => prefixLines("### ")} disabled={readOnly}>
              <span className="text-xs font-bold">H3</span>
            </ToolbarButton>
            <ToolbarButton label="List" onClick={() => prefixLines("- ")} disabled={readOnly}>
              <List className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Quote" onClick={() => prefixLines("> ")} disabled={readOnly}>
              <Quote className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Link" onClick={() => wrap("[", "](https://)", "link text")} disabled={readOnly}>
              <Link2 className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton
              label="Upload image"
              onClick={() => inlineInputRef.current?.click()}
              disabled={readOnly || uploading !== null}
            >
              <ImagePlus className="h-4 w-4" />
            </ToolbarButton>
            <ToolbarButton label="Divider" onClick={() => insertAtCursor("\n\n---\n\n")} disabled={readOnly}>
              <Minus className="h-4 w-4" />
            </ToolbarButton>
          </div>
        </div>
        <input
          ref={inlineInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          className="hidden"
          onChange={(event) => {
            const file = event.target.files?.[0]
            if (file) void uploadImage(file, "inline")
          }}
        />
        <textarea
          id="body"
          ref={bodyRef}
          value={draft.contentMd}
          onChange={(event) => update({ contentMd: event.target.value })}
          readOnly={readOnly}
          rows={18}
          placeholder="Write in markdown. Start with the point."
          className="mt-2 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm leading-relaxed outline-none focus:border-primary focus:ring-2 focus:ring-primary/20"
        />
      </div>

      <fieldset>
        <legend className="text-sm font-medium">Sources</legend>
        <div className="mt-2 space-y-2">
          {draft.sources.map((source, index) => (
            <div key={index} className="flex flex-col gap-2 sm:flex-row">
              <input
                value={source.url}
                onChange={(event) => {
                  const next = [...draft.sources]
                  next[index] = { ...next[index], url: event.target.value }
                  update({ sources: next })
                }}
                readOnly={readOnly}
                placeholder="https://source"
                className="min-w-0 flex-1 rounded-lg border border-border bg-background px-3 py-2 text-sm"
              />
              <input
                value={source.label}
                onChange={(event) => {
                  const next = [...draft.sources]
                  next[index] = { ...next[index], label: event.target.value }
                  update({ sources: next })
                }}
                readOnly={readOnly}
                placeholder="Label"
                className="w-full rounded-lg border border-border bg-background px-3 py-2 text-sm sm:w-48"
              />
            </div>
          ))}
        </div>
        {!readOnly ? (
          <button
            type="button"
            onClick={() => update({ sources: [...draft.sources, { url: "", label: "" }] })}
            className="mt-2 text-xs font-medium text-primary underline underline-offset-2"
          >
            Add another source
          </button>
        ) : null}
      </fieldset>

      <div className="rounded-xl border border-border bg-card p-4">
        <h2 className="font-display text-sm font-semibold uppercase tracking-wider text-foreground/70">
          Checklist
        </h2>
        <ul className="mt-3 space-y-1.5">
          {checklist.items.map((item) => (
            <li key={item.code} className="flex items-start gap-2 text-sm">
              {item.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
              ) : (
                <Circle
                  className={cn(
                    "mt-0.5 h-4 w-4 shrink-0",
                    item.required ? "text-destructive" : "text-muted-foreground",
                  )}
                  aria-hidden="true"
                />
              )}
              <span className={item.ok ? "text-foreground/70" : "text-foreground/90"}>
                {item.label}
                {item.hint && !item.ok ? (
                  <span className="ml-1 text-xs text-muted-foreground">({item.hint})</span>
                ) : null}
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => setShowPreview((value) => !value)}
          className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-card"
        >
          {showPreview ? "Hide preview" : "Preview"}
        </button>

        {!readOnly ? (
          <>
            <button
              type="button"
              onClick={() => void persist(draft, "manual")}
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium hover:bg-card"
            >
              Save draft
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!checklist.canSubmit || isPending}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2.5 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Send className="h-4 w-4" aria-hidden="true" />}
              Submit for review
            </button>
          </>
        ) : null}

        {submission.status === "submitted" || submission.status === "changes_requested" ? (
          <form action={withdrawSubmissionAction}>
            <input type="hidden" name="id" value={submission.id} />
            <button
              type="submit"
              className="rounded-lg border border-border px-4 py-2 text-sm font-medium text-foreground/80 hover:bg-card"
            >
              Withdraw
            </button>
          </form>
        ) : null}
      </div>

      {submitState ? (
        <div
          role="status"
          className={cn(
            "rounded-lg px-3 py-2 text-sm",
            submitState.ok
              ? "border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border border-destructive/40 bg-destructive/10 text-destructive",
          )}
        >
          <p>{submitState.message}</p>
          {submitState.failures?.length ? (
            <ul className="mt-1 list-disc pl-5 text-xs">
              {submitState.failures.map((failure) => (
                <li key={failure}>{failure}</li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}

      {showPreview ? (
        <section className="rounded-xl border border-border bg-background p-5">
          <h2 className="font-display text-lg font-bold">{draft.title || "Untitled"}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{draft.excerpt}</p>
          <div className="prose-anime prose prose-invert mt-4 max-w-none prose-sm md:prose-base">
            <ContributorMarkdown markdown={payload.contentMd} />
          </div>
        </section>
      ) : null}
    </div>
  )
}

function ToolbarButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string
  onClick: () => void
  disabled?: boolean
  children: React.ReactNode
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
      title={label}
      className="flex h-8 w-8 items-center justify-center rounded-md border border-border text-foreground/70 hover:bg-card disabled:opacity-40"
    >
      {children}
    </button>
  )
}
