import { describe, expect, it } from "vitest"
import {
  decodeHtmlEntities,
  isSafeHref,
  sanitizeContributorMarkdown,
  scanContributorMarkdown,
  stripRawHtml,
} from "./markdown"
import { diffLines, diffSummary } from "./diff"

const HOSTS = ["res.cloudinary.com"]

describe("isSafeHref", () => {
  it("accepts https, mailto and site-relative links", () => {
    expect(isSafeHref("https://example.com/a")).toBe(true)
    expect(isSafeHref("mailto:press@otakunaija.name.ng")).toBe(true)
    expect(isSafeHref("/blog/a-post")).toBe(true)
    expect(isSafeHref("#section")).toBe(true)
  })

  it("rejects javascript:, data:, vbscript:, file: and protocol-relative URLs", () => {
    expect(isSafeHref("javascript:alert(1)")).toBe(false)
    expect(isSafeHref("JaVaScRiPt:alert(1)")).toBe(false)
    expect(isSafeHref("  javascript:alert(1)")).toBe(false)
    expect(isSafeHref("java\tscript:alert(1)")).toBe(false)
    expect(isSafeHref("data:text/html;base64,PHNjcmlwdD4=")).toBe(false)
    expect(isSafeHref("vbscript:msgbox(1)")).toBe(false)
    expect(isSafeHref("file:///etc/passwd")).toBe(false)
    expect(isSafeHref("//evil.example/a")).toBe(false)
  })

  it("sees through HTML entities in the protocol", () => {
    expect(decodeHtmlEntities("&#106;avascript:alert(1)")).toBe("javascript:alert(1)")
    expect(decodeHtmlEntities("&#x6A;avascript:alert(1)")).toBe("javascript:alert(1)")
    expect(decodeHtmlEntities("javascript&colon;alert(1)")).toBe("javascript:alert(1)")
    expect(isSafeHref("&#106;avascript:alert(1)")).toBe(false)
    expect(isSafeHref("javascript&colon;alert(1)")).toBe(false)
  })
})

describe("stripRawHtml", () => {
  it("removes script, style and iframe together with their content", () => {
    const out = stripRawHtml('Hello <script>alert("x")</script><style>body{}</style><iframe src="https://x"></iframe> world')
    expect(out).toBe("Hello  world")
    expect(out).not.toContain("alert")
    expect(out).not.toContain("iframe")
  })

  it("removes event handlers and inline tags but keeps the words", () => {
    const out = stripRawHtml('A <b>bold</b> word <img src=x onerror="alert(1)"> here')
    expect(out).toContain("bold")
    expect(out).not.toContain("onerror")
    expect(out).not.toContain("<b>")
  })

  it("removes SVG payloads", () => {
    const out = stripRawHtml('<svg><script>alert(1)</script></svg>after')
    expect(out).toBe("after")
  })

  it("keeps markdown autolinks", () => {
    const out = stripRawHtml("See <https://example.com/a> and <mailto:a@b.co>")
    expect(out).toContain("<https://example.com/a>")
    expect(out).toContain("<mailto:a@b.co>")
  })

  it("removes HTML comments that could hide markup", () => {
    expect(stripRawHtml("a <!-- <script>x</script> --> b")).toBe("a  b")
  })
})

describe("scanContributorMarkdown", () => {
  it("reports unsafe links, hotlinked images and external links", () => {
    const markdown = [
      "[ok](https://example.com/a)",
      "[bad](javascript:alert)",
      "![ours](https://res.cloudinary.com/demo/a.png)",
      "![theirs](https://evil.example/b.png)",
    ].join("\n")
    const scan = scanContributorMarkdown(markdown, { imageHosts: HOSTS })
    expect(scan.unsafeLinks).toEqual(["javascript:alert"])
    expect(scan.hotlinkedImages).toEqual(["https://evil.example/b.png"])
    expect(scan.externalLinks).toContain("https://example.com/a")
  })

  it("does not count internal links as external", () => {
    const scan = scanContributorMarkdown("[a](/blog/x) [b](https://otakunaija.name.ng/blog/y)", {
      imageHosts: HOSTS,
    })
    expect(scan.externalLinks).toHaveLength(0)
  })
})

describe("sanitizeContributorMarkdown", () => {
  it("keeps safe content and removes the dangerous parts", () => {
    const input = [
      "# Title",
      "",
      "Text with [a link](https://example.com) and [a bad one](javascript:alert(1)).",
      "",
      "![ok](https://res.cloudinary.com/demo/a.png)",
      "![no](https://evil.example/b.png)",
      "",
      "<script>alert(1)</script>",
    ].join("\n")
    const out = sanitizeContributorMarkdown(input, HOSTS)
    expect(out).toContain("https://example.com")
    expect(out).toContain("https://res.cloudinary.com/demo/a.png")
    expect(out).not.toContain("javascript:")
    expect(out).not.toContain("evil.example")
    expect(out).not.toContain("<script")
    // The link text survives when only the target is unsafe.
    expect(out).toContain("a bad one")
  })
})

describe("diffLines", () => {
  it("reports added and removed lines", () => {
    const rows = diffLines("one\ntwo\nthree", "one\nTWO\nthree\nfour")
    const summary = diffSummary(rows)
    expect(summary.added).toBe(2)
    expect(summary.removed).toBe(1)
    expect(rows.find((row) => row.type === "same")?.text).toBe("one")
  })

  it("handles empty inputs", () => {
    expect(diffLines("", "")).toHaveLength(0)
    expect(diffSummary(diffLines("a", "a"))).toEqual({ added: 0, removed: 0 })
  })
})
