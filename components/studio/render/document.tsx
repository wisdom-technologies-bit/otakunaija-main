import type { ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { isAllowedLinkHref } from "@/lib/studio/validate"
import { SpoilerReveal } from "@/components/studio/render/spoiler-reveal"
import { CitationMarker } from "@/components/studio/render/citation-marker"
import { EmbedFacade } from "@/components/studio/render/embed-facade"
import { CopyHeadingLink } from "@/components/studio/render/copy-heading-link"
import { ImageCompare } from "@/components/studio/render/image-compare"
import { SortableTable } from "@/components/studio/render/sortable-table"

/**
 * JSON -> React, on the server.
 *
 * No editor code, no ProseMirror, no client JS beyond three tiny islands
 * (spoiler reveal, citation popover, embed facade) plus the heading copy link.
 * Reader pages must not gain the editor bundle: this file only imports the
 * schema constants, never the schema itself.
 */

type JsonNode = {
  type?: string
  attrs?: Record<string, unknown>
  content?: JsonNode[]
  marks?: { type?: string; attrs?: Record<string, unknown> }[]
  text?: string
}

/** What a mention needs to become a link: the entity's own type and slug. */
export type EntityLinkMap = Record<number, { type: string; slug: string; name: string }>

/**
 * Everything a render needs that is not in the document itself.
 *
 * `citations` is the parsed sources list, so a marker can show its own source
 * instead of pointing at the list at the bottom.
 * `citationMode` is "sidenote" only when the page has no infobox rail: the rail
 * and the margin notes want the same strip of screen, and the rail wins.
 * `hoistInfobox` tells the renderer that the page has taken the top-level
 * infoboxes into the rail, so it must not draw them a second time.
 */
type RenderContext = {
  entities: EntityLinkMap
  citations: { label: string; url: string }[]
  citationMode: "popover" | "sidenote"
  hoistInfobox: boolean
}

const CALLOUT_LABELS: Record<string, string> = {
  info: "Info",
  warning: "Warning",
  tip: "Tip",
}

function slugify(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-")
    .slice(0, 80)
}

function textOf(node: JsonNode): string {
  if (node.type === "text") return node.text ?? ""
  return (node.content ?? []).map(textOf).join("")
}

function applyMarks(text: ReactNode, node: JsonNode, key: string): ReactNode {
  let out = text
  for (const mark of node.marks ?? []) {
    if (mark.type === "bold") out = <strong key={`${key}-b`}>{out}</strong>
    else if (mark.type === "italic") out = <em key={`${key}-i`}>{out}</em>
    else if (mark.type === "strike") out = <s key={`${key}-s`}>{out}</s>
    else if (mark.type === "code") out = <code key={`${key}-c`}>{out}</code>
    else if (mark.type === "ruby") {
      // Prompt 54 Part 2.4. <rp> keeps the reading readable in a browser with
      // no ruby support: it shows "base (reading)" instead of gluing them.
      const reading = String(mark.attrs?.reading ?? "")
      if (reading) {
        out = (
          <ruby key={`${key}-r`}>
            {out}
            <rp>(</rp>
            <rt>{reading}</rt>
            <rp>)</rp>
          </ruby>
        )
      }
    }
    else if (mark.type === "link") {
      const href = typeof mark.attrs?.href === "string" ? mark.attrs.href : ""
      if (!isAllowedLinkHref(href)) continue
      const external = /^https?:/i.test(href)
      out = (
        <a
          key={`${key}-a`}
          href={href}
          {...(external ? { rel: "nofollow ugc noopener", target: "_blank" } : {})}
        >
          {out}
        </a>
      )
    }
  }
  return out
}

function renderInline(nodes: JsonNode[] | undefined, keyPrefix: string, ctx: RenderContext): ReactNode[] {
  return (nodes ?? []).map((node, index) => {
    const key = `${keyPrefix}-${index}`
    if (node.type === "text") return <span key={key}>{applyMarks(node.text ?? "", node, key)}</span>
    if (node.type === "hardBreak") return <br key={key} />
    if (node.type === "citation") {
      const citationIndex = Number(node.attrs?.index ?? 1)
      return (
        <CitationMarker
          key={key}
          index={citationIndex}
          item={ctx.citations[citationIndex - 1]}
          mode={ctx.citationMode}
        />
      )
    }
    if (node.type === "entityMention") {
      const entityId = Number(node.attrs?.entityId ?? 0)
      const label = String(node.attrs?.label ?? "")
      const target = ctx.entities[entityId]
      // No JavaScript: a mention is a plain link. The hover card is added by a
      // lazy island that reads the same href (Part 5).
      if (!target) return <span key={key}>{label}</span>
      return (
        <a
          key={key}
          href={`/topics/${target.type}/${target.slug}`}
          className="entity-mention"
          data-entity-id={entityId}
        >
          {label}
        </a>
      )
    }
    if (node.type === "image") {
      return <InlineImage key={key} node={node} lightboxId={`lightbox-${key.replace(/[^a-z0-9-]/gi, "-")}`} />
    }
    return <span key={key}>{renderInline(node.content, key, ctx)}</span>
  })
}

function cloudinarySrcSet(src: string): string | null {
  if (!src.includes("res.cloudinary.com") || !src.includes("/upload/")) return null
  const widths = [320, 640, 960, 1280]
  return widths
    .map((width) => {
      const transformed = src.replace("/upload/", `/upload/f_auto,q_auto,w_${width}/`)
      return `${transformed} ${width}w`
    })
    .join(", ")
}

function InlineImage({ node, lightboxId }: { node: JsonNode; lightboxId: string }) {
  const src = typeof node.attrs?.src === "string" ? node.attrs.src : ""
  const alt = typeof node.attrs?.alt === "string" ? node.attrs.alt : ""
  const credit = typeof node.attrs?.credit === "string" ? node.attrs.credit : ""
  const caption = typeof node.attrs?.caption === "string" ? node.attrs.caption : ""
  const width = Number(node.attrs?.width ?? 0) || 1200
  const height = Number(node.attrs?.height ?? 0) || 800
  const blur = typeof node.attrs?.blurDataUrl === "string" ? node.attrs.blurDataUrl : null
  const color = typeof node.attrs?.dominantColor === "string" ? node.attrs.dominantColor : undefined
  const srcSet = cloudinarySrcSet(src)
  const float = node.attrs?.float === "right"

  if (!src) return null

  return (
    <figure className={float ? "reader-figure-float" : "my-8"} data-float={float ? "right" : undefined}>
      {/*
        Opening the picture full size is a link to a `:target` overlay: no
        JavaScript reaches the reader, the overlay is `display:none` until it is
        the target, and the large image is only downloaded when it is opened.
      */}
      <a href={`#${lightboxId}`} className="reader-figure-link" aria-label={alt ? `Open image full size: ${alt}` : "Open image full size"}>
      <span
        className="block overflow-hidden rounded-xl border border-border"
        style={{ backgroundColor: color, aspectRatio: `${width} / ${height}` }}
      >
        {/* Explicit dimensions: zero layout shift. */}
        <Image
          src={src}
          alt={alt}
          width={width}
          height={height}
          sizes="(min-width: 1024px) 800px, 100vw"
          loading="lazy"
          placeholder={blur ? "blur" : "empty"}
          blurDataURL={blur ?? undefined}
          {...(srcSet ? { srcSet } : {})}
          className="h-auto w-full object-cover"
        />
      </span>
      </a>
      {caption || credit ? (
        <figcaption className="mt-2 text-xs text-muted-foreground">
          {caption}
          {caption && credit ? " — " : null}
          {credit ? <span className="italic">Credit: {credit}</span> : null}
        </figcaption>
      ) : null}
      <div id={lightboxId} className="reader-lightbox" role="dialog" aria-label={alt || "Image"}>
        <a href="#" className="reader-lightbox-close" aria-label="Close image">
          ✕
        </a>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={alt} />
      </div>
    </figure>
  )
}

function renderBlock(node: JsonNode, key: string, ctx: RenderContext): ReactNode {
  switch (node.type) {
    case "paragraph":
      return <p key={key}>{renderInline(node.content, key, ctx)}</p>

    case "heading": {
      const level = Number(node.attrs?.level ?? 2) === 3 ? 3 : 2
      const text = textOf(node)
      const id = slugify(text)
      const Tag = level === 3 ? "h3" : "h2"
      return (
        <Tag key={key} id={id} className="group scroll-mt-24">
          {renderInline(node.content, key, ctx)}
          <CopyHeadingLink id={id} />
        </Tag>
      )
    }

    case "bulletList":
      return <ul key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}</ul>

    case "orderedList":
      return <ol key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}</ol>

    case "listItem":
      return <li key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}</li>

    case "blockquote":
      return <blockquote key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}</blockquote>

    case "codeBlock":
      return (
        <pre key={key} className="overflow-x-auto">
          <code>{textOf(node)}</code>
        </pre>
      )

    case "horizontalRule":
      return <hr key={key} />

    case "image":
      return <InlineImage key={key} node={node} lightboxId={`lightbox-${key.replace(/[^a-z0-9-]/gi, "-")}`} />

    case "table": {
      // Prompt 54 Part 2.4: a sortable table is still a plain table in the HTML.
      // The island only adds header buttons after mount, so a reader without
      // JavaScript scrolls and reads exactly the same rows.
      const table = (
        <table className="w-full border-collapse text-sm">
          {node.attrs?.sortable === true ? (
            <thead>{(node.content ?? []).slice(0, 1).map((row, i) => renderBlock(row, `${key}-r${i}`, ctx))}</thead>
          ) : null}
          <tbody>
            {(node.attrs?.sortable === true ? (node.content ?? []).slice(1) : node.content ?? []).map((row, i) =>
              renderBlock(row, `${key}-r${i}`, ctx),
            )}
          </tbody>
        </table>
      )
      if (node.attrs?.sortable === true) {
        return (
          <SortableTable key={key} label="Sortable table">
            {table}
          </SortableTable>
        )
      }
      return (
        <div key={key} className="my-6 overflow-x-auto rounded-xl border border-border" role="region" aria-label="Table" tabIndex={0}>
          {table}
        </div>
      )
    }

    case "tableRow":
      return <tr key={key}>{(node.content ?? []).map((cell, i) => renderBlock(cell, `${key}-c${i}`, ctx))}</tr>

    case "tableHeader":
      return (
        <th key={key} className="border-b border-border px-3 py-2 text-left font-semibold">
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}
        </th>
      )

    case "tableCell":
      return (
        <td key={key} className="border-b border-border/60 px-3 py-2 align-top">
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}
        </td>
      )

    case "infobox": {
      const rows = (node.attrs?.rows ?? []) as { label?: string; value?: string }[]
      const title = String(node.attrs?.title ?? "")
      if (rows.length === 0) return null
      // The page has moved this box into the rail (or the collapsible card above
      // the body). Drawing it here as well would show it twice.
      if (ctx.hoistInfobox && key.split("-").length === 1) return null
      return (
        <aside key={key} className="my-6 rounded-xl border border-border bg-card/60 px-4 py-3">
          {title ? <p className="mb-2 text-sm font-semibold">{title}</p> : null}
          <dl className="divide-y divide-border/60 text-sm">
            {rows.map((row, index) => (
              <div key={`${key}-r${index}`} className="grid grid-cols-[minmax(0,40%)_1fr] gap-3 py-1.5">
                <dt className="text-muted-foreground">{row.label}</dt>
                <dd>{row.value}</dd>
              </div>
            ))}
          </dl>
        </aside>
      )
    }

    case "timeline": {
      const items = (node.attrs?.items ?? []) as { date?: string; label?: string; detail?: string }[]
      if (items.length === 0) return null
      return (
        <section key={key} className="my-6">
          {node.attrs?.title ? <p className="mb-2 text-sm font-semibold">{String(node.attrs.title)}</p> : null}
          <ol className="relative border-l border-border pl-4 text-sm">
            {items.map((item, index) => (
              <li key={`${key}-i${index}`} className="mb-3 last:mb-0">
                <time className="block text-xs uppercase tracking-wide text-muted-foreground">{item.date}</time>
                <span className="font-medium">{item.label}</span>
                {item.detail ? <span className="block text-muted-foreground">{item.detail}</span> : null}
              </li>
            ))}
          </ol>
        </section>
      )
    }

    case "comparison": {
      const columns = (node.attrs?.columns ?? []) as string[]
      const rows = (node.attrs?.rows ?? []) as { label?: string; values?: string[] }[]
      if (columns.length === 0) return null
      return (
        <section key={key} className="my-6 overflow-x-auto">
          {node.attrs?.title ? <p className="mb-2 text-sm font-semibold">{String(node.attrs.title)}</p> : null}
          <table className="w-full border-collapse text-sm">
            <thead>
              <tr>
                <th className="border-b border-border px-3 py-2 text-left font-semibold" scope="col">
                  <span className="sr-only">Criterion</span>
                </th>
                {columns.map((column, index) => (
                  <th key={`${key}-c${index}`} scope="col" className="border-b border-border px-3 py-2 text-left font-semibold">
                    {column}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr key={`${key}-r${index}`}>
                  <th scope="row" className="border-b border-border/60 px-3 py-2 text-left font-medium text-muted-foreground">
                    {row.label}
                  </th>
                  {(row.values ?? []).map((value, cell) => (
                    <td key={`${key}-r${index}-v${cell}`} className="border-b border-border/60 px-3 py-2 align-top">
                      {value}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )
    }

    case "callout": {
      const kind = String(node.attrs?.kind ?? "info")
      return (
        <aside key={key} data-callout={kind} className={`my-6 rounded-xl border px-4 py-3 callout-${kind}`}>
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide">{CALLOUT_LABELS[kind] ?? "Note"}</p>
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}
        </aside>
      )
    }

    case "spoilerBlock":
      return (
        <SpoilerReveal key={key} label={String(node.attrs?.label ?? "Spoiler")}>
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, ctx))}
        </SpoilerReveal>
      )

    case "imageCompare": {
      const before = {
        src: String(node.attrs?.beforeSrc ?? ""),
        alt: String(node.attrs?.beforeAlt ?? ""),
        credit: String(node.attrs?.beforeCredit ?? ""),
        label: String(node.attrs?.beforeLabel ?? "Before"),
      }
      const after = {
        src: String(node.attrs?.afterSrc ?? ""),
        alt: String(node.attrs?.afterAlt ?? ""),
        credit: String(node.attrs?.afterCredit ?? ""),
        label: String(node.attrs?.afterLabel ?? "After"),
      }
      if (!before.src || !after.src) return null
      return (
        <ImageCompare
          key={key}
          title={String(node.attrs?.title ?? "")}
          before={before}
          after={after}
          width={Number(node.attrs?.width ?? 0) || 1200}
          height={Number(node.attrs?.height ?? 0) || 675}
        />
      )
    }

    case "embed":
      // Prompt 54 Part 2.3: an embed is a picture-sized thing inside a column of
      // text, so it is capped instead of stretching to the full measure.
      return (
        <div key={key} className="reader-embed">
          <EmbedFacade
            provider={String(node.attrs?.provider ?? "youtube")}
            id={String(node.attrs?.id ?? "")}
          />
        </div>
      )

    case "citationsList": {
      const items = Array.isArray(node.attrs?.items)
        ? (node.attrs?.items as { label: string; url: string }[])
        : []
      if (items.length === 0) return null
      return (
        <section key={key} aria-label="Sources" className="mt-10 border-t border-border pt-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">Sources</h2>
          <ol className="mt-3 space-y-2 text-sm">
            {items.map((item, index) => (
              <li key={`${key}-${index}`} id={`citation-${index + 1}`}>
                <span className="mr-2 text-muted-foreground">{index + 1}.</span>
                {item.label}{" "}
                {item.url.startsWith("https://") ? (
                  <a
                    href={item.url}
                    rel="nofollow ugc noopener"
                    target="_blank"
                    className="break-all text-primary underline underline-offset-2"
                  >
                    {item.url.replace(/^https:\/\//, "")}
                  </a>
                ) : null}
              </li>
            ))}
          </ol>
        </section>
      )
    }

    default:
      return null
  }
}

export type StudioDocument = { type?: string; content?: JsonNode[] }

/** The sources list, so a citation marker can show its own source. */
export function extractCitations(doc: StudioDocument): { label: string; url: string }[] {
  for (const node of doc?.content ?? []) {
    if (node.type !== "citationsList") continue
    if (!Array.isArray(node.attrs?.items)) return []
    return (node.attrs.items as { label?: string; url?: string }[])
      .filter((item) => typeof item?.label === "string" && typeof item?.url === "string")
      .map((item) => ({ label: String(item.label), url: String(item.url) }))
  }
  return []
}

/** Every top-level infobox in the document, in order, for the rail. */
export function extractInfoboxes(doc: StudioDocument): { title: string; rows: { label: string; value: string }[] }[] {
  const out: { title: string; rows: { label: string; value: string }[] }[] = []
  for (const node of doc?.content ?? []) {
    if (node.type !== "infobox") continue
    const rows = Array.isArray(node.attrs?.rows) ? (node.attrs.rows as { label?: string; value?: string }[]) : []
    if (rows.length === 0) continue
    out.push({
      title: String(node.attrs?.title ?? ""),
      rows: rows.map((row) => ({ label: String(row.label ?? ""), value: String(row.value ?? "") })),
    })
  }
  return out
}

/** Renders a studio document. Never throws on an unexpected node: it skips it. */
export function StudioRenderer({
  doc,
  entities = {},
  citationMode = "popover",
  hoistInfobox = false,
}: {
  doc: StudioDocument
  entities?: EntityLinkMap
  citationMode?: "popover" | "sidenote"
  hoistInfobox?: boolean
}) {
  const content = doc?.content ?? []
  const ctx: RenderContext = { entities, citations: extractCitations(doc), citationMode, hoistInfobox }
  return <>{content.map((node, index) => renderBlock(node, `n${index}`, ctx))}</>
}

/** h2/h3 headings, in order, for the table of contents. */
export function extractHeadings(doc: StudioDocument): { id: string; text: string; level: number }[] {
  const out: { id: string; text: string; level: number }[] = []
  for (const node of doc?.content ?? []) {
    if (node.type !== "heading") continue
    const text = textOf(node).trim()
    if (!text) continue
    out.push({ id: slugify(text), text, level: Number(node.attrs?.level ?? 2) })
  }
  return out
}

export { Link }
