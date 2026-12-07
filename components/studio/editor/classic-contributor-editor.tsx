"use client"

import { useState } from "react"
import { saveDraftAction } from "@/app/actions/submissions"
import { BLOG_CATEGORIES } from "@/lib/post-meta"

/**
 * The classic markdown editor, kept behind `?classic=1` for one release so a
 * writer who preferred it is never locked out. It writes the same fields the
 * studio writes, through the same server action that existed before.
 */
export function ClassicContributorEditor(props: {
  id: number
  readOnly: boolean
  status: string
  contentMd: string
  meta: {
    title: string
    excerpt: string
    category: string
    tags: string[]
    coverImage: string
    coverCredit: string
    sources: { url: string; label: string }[]
  }
  categories: string[]
}) {
  const [title, setTitle] = useState(props.meta.title)
  const [excerpt, setExcerpt] = useState(props.meta.excerpt)
  const [category, setCategory] = useState(props.meta.category)
  const [coverImage, setCoverImage] = useState(props.meta.coverImage)
  const [coverCredit, setCoverCredit] = useState(props.meta.coverCredit)
  const [contentMd, setContentMd] = useState(props.contentMd)
  const [message, setMessage] = useState("")

  const save = async () => {
    const result = await saveDraftAction(props.id, {
      title,
      excerpt,
      category,
      tags: props.meta.tags,
      coverImage,
      coverCredit,
      contentMd,
      sources: props.meta.sources,
    })
    setMessage(result.message)
  }

  return (
    <div className="mx-auto max-w-3xl px-4 py-6">
      <div className="mb-4 flex items-center gap-2">
        <a href={`/contributor/articles/${props.id}/edit`} className="studio-tap text-sm text-muted-foreground">
          ← Studio editor
        </a>
        <span className="ml-auto text-xs text-muted-foreground">{message}</span>
        <button
          type="button"
          onClick={save}
          disabled={props.readOnly}
          className="studio-tap rounded-lg bg-primary px-3 py-1.5 text-xs font-semibold text-primary-foreground disabled:opacity-50"
        >
          Save draft
        </button>
      </div>

      <input
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        readOnly={props.readOnly}
        placeholder="Title"
        className="w-full border-0 bg-transparent text-2xl font-bold outline-none"
      />
      <textarea
        value={excerpt}
        onChange={(event) => setExcerpt(event.target.value)}
        readOnly={props.readOnly}
        rows={2}
        placeholder="Excerpt"
        className="mt-2 w-full resize-none rounded-md border border-border bg-card/40 px-2 py-1.5 text-sm"
      />
      <div className="mt-2 flex flex-wrap gap-2">
        <select
          value={category}
          onChange={(event) => setCategory(event.target.value)}
          disabled={props.readOnly}
          aria-label="Category"
          className="rounded-md border border-border bg-card/40 px-2 py-1.5 text-sm"
        >
          <option value="">Category…</option>
          {BLOG_CATEGORIES.map((item) => (
            <option key={item} value={item}>
              {item}
            </option>
          ))}
        </select>
        <input
          value={coverImage}
          onChange={(event) => setCoverImage(event.target.value)}
          readOnly={props.readOnly}
          placeholder="Cover image URL"
          className="min-w-0 flex-1 rounded-md border border-border bg-card/40 px-2 py-1.5 text-sm"
        />
        <input
          value={coverCredit}
          onChange={(event) => setCoverCredit(event.target.value)}
          readOnly={props.readOnly}
          placeholder="Cover credit"
          className="w-40 rounded-md border border-border bg-card/40 px-2 py-1.5 text-sm"
        />
      </div>
      <textarea
        value={contentMd}
        onChange={(event) => setContentMd(event.target.value)}
        readOnly={props.readOnly}
        rows={26}
        aria-label="Markdown body"
        className="mt-3 w-full rounded-md border border-border bg-card/40 px-3 py-2 font-mono text-sm"
      />
      <p className="mt-2 text-xs text-muted-foreground">
        Markdown. The next save in the studio editor turns this into structured content automatically.
      </p>
    </div>
  )
}
