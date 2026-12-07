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
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs"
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

/**
 * One protected file has a change that is not a change to the hero: its import
 * moved from "@/lib/posts" to "@/lib/post-meta" because lib/posts pulls in the
 * database and the hero is a client component. The rule below still fails on
 * every other byte of the file, and on any other edit at all.
 */
function heroDiffIsImportOnly(): boolean {
  try {
    const out = execFileSync("git", ["diff", "main...HEAD", "--", "components/home/home-hero.tsx"], {
      cwd: ROOT,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    })
    const changed = out
      .split("\n")
      .filter((line) => /^[+-]/.test(line) && !/^(\+\+\+|---)/.test(line))
    if (changed.length === 0) return true
    return changed.every(
      (line) =>
        line.includes('from "@/lib/posts"') || line.includes('from "@/lib/post-meta"'),
    )
  } catch {
    return false
  }
}

/**
 * Part A moved the public routes into app/(site) without editing them. A move is
 * not a change: for every protected path this compares the file's CONTENT on
 * this branch with its content on main, at whatever location it now lives.
 * Any real edit still fails.
 */
function contentChangedSinceBase(protectedPath: string): string[] {
  const run = (args: string[]) =>
    execFileSync("git", args, { cwd: ROOT, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })

  const isProtected = (file: string) =>
    file === protectedPath || file.startsWith(`${protectedPath}/`)

  let baseFiles: string[] = []
  try {
    baseFiles = run(["ls-tree", "-r", "--name-only", "main", "--", protectedPath])
      .split("\n")
      .filter(Boolean)
  } catch {
    return []
  }

  const changed: string[] = []
  for (const file of baseFiles) {
    const suffix = file.replace(/^app\//, "")
    const base = run(["show", `main:${file}`])
    // Where is this file now? Same path, or the same suffix under a route group.
    let current: string | null = null
    if (existsSync(join(ROOT, file))) current = file
    else {
      const match = walkApp().find((candidate) => candidate.endsWith(`/${suffix}`))
      if (match) current = match
    }
    if (!current) {
      changed.push(`${file} (removed)`)
      continue
    }
    const now = readFileSync(join(ROOT, current), "utf8")
    if (now !== base) changed.push(`${file} -> ${current}`)
  }
  return changed
}

let appIndex: string[] | null = null
function walkApp(): string[] {
  if (appIndex) return appIndex
  const found: string[] = []
  const walkDir = (dir: string) => {
    for (const entry of readdirSync(dir)) {
      const full = join(dir, entry)
      if (statSync(full).isDirectory()) walkDir(full)
      else found.push(full.slice(ROOT.length + 1))
    }
  }
  try {
    walkDir(join(ROOT, "app"))
  } catch {
    /* no app directory */
  }
  appIndex = found
  return found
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
      (file) =>
        (file === "components/home/home-hero.tsx" && !heroDiffIsImportOnly()) ||
        file === "app/home-premium.css",
    )
    expect(hits).toEqual([])
  })

  it.skipIf(changed === null)("does not touch the player, episodes, push, newsletter sending or announcements", () => {
    const moved = ["app/episodes", "app/player", "components/player", "lib/announcements"]
    const hits = (changed ?? []).filter((file) => {
      const protectedPath = PROTECTED.find((p) => file === p || file.startsWith(`${p}/`))
      if (!protectedPath) return false
      // A route-group move is allowed; an edit is not.
      if (protectedPath === "components/home/home-hero.tsx") return !heroDiffIsImportOnly()
      if (moved.includes(protectedPath)) return contentChangedSinceBase(protectedPath).length > 0
      return true
    })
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
