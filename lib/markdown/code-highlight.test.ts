import { createElement } from "react"
import { renderToStaticMarkup } from "react-dom/server"
import { describe, expect, it } from "vitest"
import { LegacyPostMarkdown } from "@/components/blog/post-markdown"

const render = (markdown: string) => renderToStaticMarkup(createElement(LegacyPostMarkdown, { markdown }))

describe("code blocks in a news body", () => {
  it("colours a fenced block that names its language", () => {
    const html = render("```js\nconst answer = 42\n```")
    expect(html).toContain("hljs-keyword")
    expect(html).toContain("hljs-number")
    expect(html).toContain("<pre>")
  })

  it("leaves a fence without a language as plain text", () => {
    const html = render("```\njust words\n```")
    expect(html).toContain("just words")
    expect(html).not.toContain("hljs-")
  })

  it("does not guess at an unknown language or throw", () => {
    const html = render("```nosuchlang\nsome text\n```")
    expect(html).toContain("some text")
    expect(html).not.toContain("hljs-")
  })

  it("leaves inline code alone", () => {
    const html = render("Use `pnpm test` to run the suite.")
    expect(html).toContain("<code>pnpm test</code>")
    expect(html).not.toContain("hljs-")
  })

  it("still renders the rest of the body", () => {
    const html = render("```bash\npnpm test\n```\n\n:::note\nA box after the code.\n:::")
    expect(html).toContain("hljs-")
    expect(html).toContain('data-callout="note"')
  })
})
