import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"

/**
 * The handbook must not drift from the editor.
 *
 * It is the only place a writer is told how the studio works, so a block that
 * exists in the palette but is missing from the handbook is a writer hitting a
 * wall, and a block described in the handbook that does not exist is worse. This
 * test reads the block registry and the page and compares them.
 */
const handbook = readFileSync("app/(site)/contributors/handbook/page.tsx", "utf8")

describe("writers' handbook", () => {
  it("mentions every block that is actually available", async () => {
    const { BLOCKS } = await import("@/lib/studio/blocks")
    const available = BLOCKS.filter((block) => block.available)
    const missing = available.filter((block) => {
      const label = block.label.toLowerCase()
      return !handbook.toLowerCase().includes(label)
    })
    expect(missing.map((block) => block.label)).toEqual([])
  })

  it("documents the mention triggers the editor listens for", () => {
    expect(handbook).toContain("@")
    expect(handbook).toContain("[[")
  })

  it("does not promise a feature the studio does not have", () => {
    // Guards against cheerful handbook copy outrunning the code.
    const forbidden = ["coming soon", "will be available", "scheduled publishing"]
    for (const phrase of forbidden) {
      expect(handbook.toLowerCase()).not.toContain(phrase)
    }
  })

  it("is reachable from the public contributor page and the studio help page", () => {
    expect(readFileSync("app/(site)/contributors/page.tsx", "utf8")).toContain("/contributors/handbook")
    expect(readFileSync("app/(studio)/contributor/(dashboard)/help/page.tsx", "utf8")).toContain("/contributors/handbook")
  })
})
