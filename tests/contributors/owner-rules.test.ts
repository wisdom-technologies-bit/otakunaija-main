/**
 * The owner's standing rules, checked against the tree.
 *
 * 1. The homepage hero is not touched.
 * 2. The player, episodes, push, newsletter sending and the announcement system
 *    are not touched.
 * 3. "Write for OtakuNaija" appears in the footer only.
 *
 * The first two are checked against the merge base with git when history is
 * available (skipped in a shallow export, where the report carries the same
 * evidence).
 */

import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(import.meta.dirname, "..", "..")
const read = (path: string) => readFileSync(join(ROOT, path), "utf8")

function changedSinceBase(): string[] | null {
  try {
    const out = execFileSync("git", ["diff", "--name-only", "main...HEAD"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    return out.split("\n").filter(Boolean)
  } catch {
    return null
  }
}

const PROTECTED = [
  "components/home/home-hero.tsx",
  "app/home-premium.css",
  "app/episodes",
  "app/player",
  "components/player",
  "lib/push.ts",
  "lib/newsletter/send.ts",
  "app/actions/announcements.ts",
  "lib/announcements",
]

describe("owner rules", () => {
  const changed = changedSinceBase()

  it.skipIf(changed === null)("does not touch the homepage hero", () => {
    const hits = (changed ?? []).filter(
      (file) => file === "components/home/home-hero.tsx" || file === "app/home-premium.css",
    )
    expect(hits).toEqual([])
  })

  it.skipIf(changed === null)("does not touch the player, episodes, push, newsletter sending or announcements", () => {
    const hits = (changed ?? []).filter((file) => PROTECTED.some((p) => file === p || file.startsWith(`${p}/`)))
    expect(hits).toEqual([])
  })

  it("the footer is the only place that links to the contributor program", () => {
    expect(read("components/site-footer.tsx")).toContain('href="/contributors"')
    expect(read("components/site-header.tsx")).not.toContain("/contributors")
    expect(read("components/home/home-hero.tsx")).not.toContain("/contributors")
  })

  it("the homepage hero file has no contributor code", () => {
    expect(read("components/home/home-hero.tsx")).not.toMatch(/contributor/i)
  })
})
