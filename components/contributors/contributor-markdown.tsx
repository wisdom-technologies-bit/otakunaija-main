import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import rehypeSanitize from "rehype-sanitize"
import {
  contributorSanitizeSchema,
  decodeHtmlEntities,
  isExternalHref,
  isSafeHref,
} from "@/lib/contributors/markdown"
import { allowedImageHosts } from "@/lib/contributors/images"

/**
 * The one renderer for contributor content. Used by the public post page and by
 * the editor's live preview, so what a contributor sees while writing is
 * exactly what readers get.
 *
 * No rehype-raw. `rehype-sanitize` runs first with an explicit allow-list, then
 * `rehypeRestrictImages` drops any image whose host is not ours.
 */

type HastNode = {
  type: string
  tagName?: string
  properties?: Record<string, unknown>
  children?: HastNode[]
  value?: string
}

function imageHostAllowed(src: string, hosts: string[]): boolean {
  try {
    const url = new URL(decodeHtmlEntities(src))
    return url.protocol === "https:" && hosts.includes(url.hostname.toLowerCase())
  } catch {
    return false
  }
}

/** Removes <img> elements that point at a host we do not serve images from. */
function rehypeRestrictImages(options: { hosts: string[] }) {
  const hosts = options.hosts
  return (tree: unknown) => {
    const root = tree as HastNode
    const walk = (node: HastNode) => {
      if (!node.children) return
      node.children = node.children.filter((child) => {
        if (child.type === "element" && child.tagName === "img") {
          const src = typeof child.properties?.src === "string" ? (child.properties.src as string) : ""
          return imageHostAllowed(src, hosts)
        }
        walk(child)
        return true
      })
    }
    walk(root)
  }
}

export function ContributorMarkdown({
  markdown,
  className,
}: {
  markdown: string
  className?: string
}) {
  const hosts = allowedImageHosts()

  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[
        rehypeSanitize(contributorSanitizeSchema),
        [rehypeRestrictImages, { hosts }],
      ] as never}
      components={{
        a({ href, children, ...props }) {
          const target = typeof href === "string" ? href : ""
          if (!isSafeHref(target)) {
            // Unsafe target: keep the words, lose the link.
            return <span {...props}>{children}</span>
          }
          const text = String(children)
          const looksLikeUrl = /^https?:\/\//i.test(text.trim())
          const spoofed = looksLikeUrl && decodeHtmlEntities(text.trim()) !== decodeHtmlEntities(target.trim())
          const external = isExternalHref(target)
          return (
            <a
              {...props}
              href={target}
              {...(external ? { target: "_blank", rel: "nofollow ugc noopener" } : {})}
            >
              {/* Link text that claims to be a different URL is replaced by the
                  real destination, so a reader can never be shown one host and
                  sent to another. */}
              {spoofed ? target : children}
            </a>
          )
        },
        img({ src, alt, title }) {
          const source = typeof src === "string" ? src : ""
          if (!imageHostAllowed(source, hosts)) return null
          return (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={source}
              alt={alt ?? ""}
              title={title ?? undefined}
              loading="lazy"
              decoding="async"
              referrerPolicy="no-referrer"
              className="my-6 w-full rounded-xl border border-border"
            />
          )
        },
      }}
    >
      {markdown}
    </ReactMarkdown>
  )
}
