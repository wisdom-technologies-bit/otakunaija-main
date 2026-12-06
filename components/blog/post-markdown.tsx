import ReactMarkdown from "react-markdown"
import remarkGfm from "remark-gfm"
import rehypeRaw from "rehype-raw"
import { SocialPreview } from "@/components/social-preview"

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
export function LegacyPostMarkdown({ markdown }: { markdown: string }) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      rehypePlugins={[rehypeRaw]}
      components={{
        a({ href, children, ...props }) {
          const text = String(children)

          // Automatically turn a standalone URL into an OG preview
          if (href && text === href && /^https?:\/\//i.test(href)) {
            return <SocialPreview url={href} />
          }

          return (
            <a href={href} {...props} target="_blank" rel="noopener noreferrer">
              {children}
            </a>
          )
        },
      }}
    >
      {markdown}
    </ReactMarkdown>
  )
}
