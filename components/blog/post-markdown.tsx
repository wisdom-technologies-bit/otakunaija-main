import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import rehypeHighlight from "rehype-highlight"
import rehypeRaw from "rehype-raw"
import { ArticleCallout } from "@/components/blog/article-callout"
import { ArticlePullQuote } from "@/components/blog/article-pull-quote"
import { SocialPreview } from "@/components/social-preview"
import { isCalloutKind, remarkArticleBlocks } from "@/lib/markdown/blocks"
import { createEntityLinker, remarkEntityLinks, type EntityLinker } from "@/lib/entities/autolink"

/** Used when the caller has no entity list: the plugin then does nothing. */
const NO_ENTITIES = createEntityLinker([])

/**
 * The ORIGINAL renderer, unchanged, for posts that did not come from the
 * contributor program (author is a plain string such as "OtakuNaija News").
 *
 * It keeps `rehype-raw`, which is why contributor posts never use it: raw HTML
 * from a contributor would be an XSS hole. Contributor posts go through
 * `ContributorMarkdown` instead (no rehype-raw, allow-list sanitiser).
 *
 * Extracted from app/blog/[slug]/page.tsx so the two pipelines can be chosen by
 * `post.contributor_id` without touching this one.
 */
export function LegacyPostMarkdown({
  markdown,
  entityLinker,
}: {
  markdown: string
  /**
   * Built once per article and shared across chunks, so an entity is linked at
   * its first mention only and the automaton is not rebuilt per paragraph.
   */
  entityLinker?: EntityLinker
}) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm, remarkArticleBlocks, [remarkEntityLinks, entityLinker ?? NO_ENTITIES]]}
      /*
        Highlighting runs after rehype-raw, and only for a fence that names its
        language: guessing at a plain block would colour ordinary text.
      */
      rehypePlugins={[
        rehypeRaw,
        [
          rehypeHighlight,
          {
            detect: false,
            ignoreMissing: true,
            subset: ["bash", "css", "diff", "html", "javascript", "json", "jsx", "markdown", "python", "sql", "typescript", "tsx", "yaml"],
          },
        ],
      ]}
      components={{
        a({ href, children, node: _node, ...props }) {
          const text = String(children)

          // Automatically turn a standalone URL into an OG preview
          if (href && text === href && /^https?:\/\//i.test(href)) {
            return <SocialPreview url={href} />
          }

          /*
            Only an off-site link opens in a new tab. An entity link points at
            our own topic page and must stay in the same tab. `node` is
            react-markdown's AST node and must not reach the DOM, where it used
            to render as node="[object Object]".
          */
          const external = Boolean(href && /^https?:\/\//i.test(href))
          return (
            <a
              href={href}
              {...props}
              {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
            >
              {children}
            </a>
          )
        },
        blockquote({ children, className, ...rest }) {
          const props = rest as Record<string, unknown>
          if (props["data-pullquote"]) {
            return <ArticlePullQuote attribution={String(props["data-pullquote-by"] ?? "")}>{children}</ArticlePullQuote>
          }
          return <blockquote className={className}>{children}</blockquote>
        },
        aside({ children, className, ...rest }) {
          const kind = (rest as Record<string, unknown>)["data-callout"]
          if (!isCalloutKind(kind)) return <aside className={className}>{children}</aside>
          const title = String((rest as Record<string, unknown>)["data-callout-title"] ?? "")
          return (
            <ArticleCallout kind={kind} title={title}>
              {children}
            </ArticleCallout>
          )
        },
      }}
    >
      {markdown}
    </ReactMarkdown>
  )
}
