"use client"

/**
 * The handbook editor.
 *
 * Deliberately the SAME content schema and the SAME renderer as an article:
 * `studioExtensions` builds the TipTap schema and `StudioRenderer` draws the
 * preview, so a handbook page can hold a callout, a list or a table and an
 * editor sees exactly what a writer will read. It is a smaller surface than
 * `StudioEditor` because a handbook page has no cover, excerpt, tags,
 * categories, mentions or checks: it has a title, a body and an order.
 *
 * That is a decision, not a shortcut: bolting the article editor onto a page
 * with no article metadata would have meant threading a dozen irrelevant props
 * through the most complicated component in the product. The parts that matter
 * (schema, renderer, revision history, ProseMirror JSON on the wire) are shared.
 */

import { useEffect, useMemo, useState, useTransition } from "react"
import { EditorContent, useEditor } from "@tiptap/react"
import { Bold, Italic, List, ListOrdered, Quote, Redo2, Undo2 } from "lucide-react"
import { emptyDoc, studioExtensions } from "@/lib/studio/schema"
import { StudioRenderer } from "@/components/studio/render/document"
import { saveHandbookPageAction } from "@/app/actions/handbook"

type Props = {
  initial: {
    slug: string
    title: string
    bodyJson: unknown
    sortOrder: number
    published: boolean
  }
  isNew: boolean
  revisions: { id: number; version: number; createdAt: string; editor: string | null }[]
}

export function HandbookEditor({ initial, isNew, revisions }: Props) {
  const [slug, setSlug] = useState(initial.slug)
  const [title, setTitle] = useState(initial.title)
  const [sortOrder, setSortOrder] = useState(String(initial.sortOrder))
  const [published, setPublished] = useState(initial.published)
  const [preview, setPreview] = useState(false)
  const [status, setStatus] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pending, startTransition] = useTransition()

  const editor = useEditor({
    extensions: studioExtensions,
    content: (initial.bodyJson as Record<string, unknown>) ?? emptyDoc,
    immediatelyRender: false,
    editorProps: { attributes: { class: "prose-anime prose prose-invert max-w-none min-h-[40vh] focus:outline-none" } },
  })

  // The body changes outside React's control, so the preview reads it on demand
  // rather than subscribing to every keystroke.
  const [docSnapshot, setDocSnapshot] = useState<unknown>(initial.bodyJson)
  useEffect(() => {
    if (!editor) return
    const sync = () => setDocSnapshot(editor.getJSON())
    editor.on("update", sync)
    return () => {
      editor.off("update", sync)
    }
  }, [editor])

  const json = useMemo(() => docSnapshot as { type?: string; content?: never[] }, [docSnapshot])

  function save() {
    if (!editor) return
    setError(null)
    setStatus(null)
    startTransition(async () => {
      const result = await saveHandbookPageAction({
        slug,
        title,
        bodyJson: editor.getJSON(),
        sortOrder: Number(sortOrder) || 0,
        published,
      })
      if (result.ok) {
        setStatus("Saved.")
        if (isNew) window.location.href = `/admin/studio/handbook/${result.slug}`
      } else {
        setError(result.error)
      }
    })
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block text-sm">
          <span className="text-xs font-medium text-muted-foreground">Title</span>
          <input
            value={title}
            onChange={(event) => setTitle(event.target.value.slice(0, 160))}
            maxLength={160}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
        <label className="block text-sm">
          <span className="text-xs font-medium text-muted-foreground">Slug</span>
          <input
            value={slug}
            onChange={(event) => setSlug(event.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-"))}
            maxLength={80}
            disabled={!isNew}
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 font-mono text-sm disabled:opacity-60"
          />
          <span className="mt-1 block text-[11px] text-muted-foreground">
            /contributors/handbook/{slug || "…"}
          </span>
        </label>
        <label className="block text-sm">
          <span className="text-xs font-medium text-muted-foreground">Order</span>
          <input
            value={sortOrder}
            onChange={(event) => setSortOrder(event.target.value.replace(/[^0-9-]/g, ""))}
            inputMode="numeric"
            className="mt-1 w-full rounded-lg border border-border bg-background px-3 py-2 text-sm"
          />
        </label>
        <label className="mt-6 flex items-center gap-2 text-sm">
          <input type="checkbox" checked={published} onChange={(event) => setPublished(event.target.checked)} />
          Published
        </label>
      </div>

      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-border p-2">
        <button type="button" onClick={() => editor?.chain().focus().toggleBold().run()} aria-label="Bold" className="rounded p-1.5 hover:bg-muted">
          <Bold className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => editor?.chain().focus().toggleItalic().run()} aria-label="Italic" className="rounded p-1.5 hover:bg-muted">
          <Italic className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => editor?.chain().focus().toggleBulletList().run()} aria-label="Bulleted list" className="rounded p-1.5 hover:bg-muted">
          <List className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => editor?.chain().focus().toggleOrderedList().run()} aria-label="Numbered list" className="rounded p-1.5 hover:bg-muted">
          <ListOrdered className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => editor?.chain().focus().toggleBlockquote().run()} aria-label="Quote" className="rounded p-1.5 hover:bg-muted">
          <Quote className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => editor?.chain().focus().toggleHeading({ level: 2 }).run()} className="rounded px-2 py-1 text-xs hover:bg-muted">
          H2
        </button>
        <button type="button" onClick={() => editor?.chain().focus().toggleHeading({ level: 3 }).run()} className="rounded px-2 py-1 text-xs hover:bg-muted">
          H3
        </button>
        <button type="button" onClick={() => editor?.chain().focus().undo().run()} aria-label="Undo" className="rounded p-1.5 hover:bg-muted">
          <Undo2 className="h-4 w-4" />
        </button>
        <button type="button" onClick={() => editor?.chain().focus().redo().run()} aria-label="Redo" className="rounded p-1.5 hover:bg-muted">
          <Redo2 className="h-4 w-4" />
        </button>
        <span className="mx-1 h-5 w-px bg-border" />
        <button
          type="button"
          onClick={() => setPreview((value) => !value)}
          aria-pressed={preview}
          className="rounded px-2 py-1 text-xs hover:bg-muted aria-pressed:bg-primary/10"
        >
          {preview ? "Edit" : "Preview"}
        </button>
      </div>

      <div className="rounded-lg border border-border p-4">
        {preview ? (
          <div className="prose-anime prose prose-invert max-w-[68ch] prose-sm">
            <StudioRenderer doc={json} />
          </div>
        ) : (
          <EditorContent editor={editor} />
        )}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground disabled:opacity-60"
        >
          {pending ? "Saving…" : "Save page"}
        </button>
        {status ? <span className="text-sm text-muted-foreground" role="status">{status}</span> : null}
        {error ? <span className="text-sm text-destructive" role="alert">{error}</span> : null}
      </div>

      {revisions.length > 0 ? (
        <section aria-labelledby="revisions-heading" className="rounded-lg border border-border p-4">
          <h2 id="revisions-heading" className="text-sm font-semibold">
            History
          </h2>
          <ol className="mt-2 space-y-1 text-xs text-muted-foreground">
            {revisions.map((revision) => (
              <li key={revision.id}>
                v{revision.version} · {new Date(revision.createdAt).toISOString().slice(0, 16).replace("T", " ")}
                {revision.editor ? ` · ${revision.editor}` : ""}
              </li>
            ))}
          </ol>
        </section>
      ) : null}
    </div>
  )
}
