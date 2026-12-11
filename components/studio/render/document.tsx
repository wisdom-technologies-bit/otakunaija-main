import type { ReactNode } from "react"
import Image from "next/image"
import Link from "next/link"
import { isAllowedLinkHref } from "@/lib/studio/validate"
import { SpoilerReveal } from "@/components/studio/render/spoiler-reveal"
import { CitationMarker } from "@/components/studio/render/citation-marker"
import { EmbedFacade } from "@/components/studio/render/embed-facade"
import { CopyHeadingLink } from "@/components/studio/render/copy-heading-link"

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

function renderInline(nodes: JsonNode[] | undefined, keyPrefix: string, entities: EntityLinkMap): ReactNode[] {
  return (nodes ?? []).map((node, index) => {
    const key = `${keyPrefix}-${index}`
    if (node.type === "text") return <span key={key}>{applyMarks(node.text ?? "", node, key)}</span>
    if (node.type === "hardBreak") return <br key={key} />
    if (node.type === "citation") {
      return <CitationMarker key={key} index={Number(node.attrs?.index ?? 1)} />
    }
    if (node.type === "entityMention") {
      const entityId = Number(node.attrs?.entityId ?? 0)
      const label = String(node.attrs?.label ?? "")
      const target = entities[entityId]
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
    return <span key={key}>{renderInline(node.content, key, entities)}</span>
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

  if (!src) return null

  return (
    <figure className="my-8">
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

function renderBlock(node: JsonNode, key: string, entities: EntityLinkMap): ReactNode {
  switch (node.type) {
    case "paragraph":
      return <p key={key}>{renderInline(node.content, key, entities)}</p>

    case "heading": {
      const level = Number(node.attrs?.level ?? 2) === 3 ? 3 : 2
      const text = textOf(node)
      const id = slugify(text)
      const Tag = level === 3 ? "h3" : "h2"
      return (
        <Tag key={key} id={id} className="group scroll-mt-24">
          {renderInline(node.content, key, entities)}
          <CopyHeadingLink id={id} />
        </Tag>
      )
    }

    case "bulletList":
      return <ul key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}</ul>

    case "orderedList":
      return <ol key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}</ol>

    case "listItem":
      return <li key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}</li>

    case "blockquote":
      return <blockquote key={key}>{(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}</blockquote>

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

    case "table":
      return (
        <div key={key} className="my-6 overflow-x-auto rounded-xl border border-border" role="region" aria-label="Table" tabIndex={0}>
          <table className="w-full border-collapse text-sm">
            <tbody>{(node.content ?? []).map((row, i) => renderBlock(row, `${key}-r${i}`, entities))}</tbody>
          </table>
        </div>
      )

    case "tableRow":
      return <tr key={key}>{(node.content ?? []).map((cell, i) => renderBlock(cell, `${key}-c${i}`, entities))}</tr>

    case "tableHeader":
      return (
        <th key={key} className="border-b border-border px-3 py-2 text-left font-semibold">
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}
        </th>
      )

    case "tableCell":
      return (
        <td key={key} className="border-b border-border/60 px-3 py-2 align-top">
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}
        </td>
      )

    case "infobox": {
      const rows = (node.attrs?.rows ?? []) as { label?: string; value?: string }[]
      const title = String(node.attrs?.title ?? "")
      if (rows.length === 0) return null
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
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}
        </aside>
      )
    }

    case "spoilerBlock":
      return (
        <SpoilerReveal key={key} label={String(node.attrs?.label ?? "Spoiler")}>
          {(node.content ?? []).map((child, i) => renderBlock(child, `${key}-${i}`, entities))}
        </SpoilerReveal>
      )

    case "embed":
      return (
        <EmbedFacade
          key={key}
          provider={String(node.attrs?.provider ?? "youtube")}
          id={String(node.attrs?.id ?? "")}
        />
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

/** Renders a studio document. Never throws on an unexpected node: it skips it. */
export function StudioRenderer({ doc, entities = {} }: { doc: StudioDocument; entities?: EntityLinkMap }) {
  const content = doc?.content ?? []
  return <>{content.map((node, index) => renderBlock(node, `n${index}`, entities))}</>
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
