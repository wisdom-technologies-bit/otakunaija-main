/**
 * Next requires every dynamic segment under the same parent to use the same
 * name. Two names ("[id]" and "[slug]") build fine but throw at runtime on the
 * first request:
 *
 *   Error: You cannot use different slug names for the same dynamic path
 *          ('id' !== 'slug')
 *
 * That is a production outage that no type check, unit test or `next build`
 * catches, so this test walks the app tree and refuses the shape.
 */

import { readdirSync, statSync } from "node:fs"
import { join, relative } from "node:path"
import { describe, expect, it } from "vitest"

const APP = join(import.meta.dirname, "..", "..", "app")
const DYNAMIC = /^\[.+\]$/

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      out.push(full)
      walk(full, out)
    }
  }
  return out
}

describe("app router dynamic segments", () => {
  const dirs = walk(APP)

  it("finds the app tree", () => {
    expect(dirs.length).toBeGreaterThan(10)
  })

  it("uses one dynamic segment name per parent", () => {
    const byParent = new Map<string, Set<string>>()

    for (const dir of dirs) {
      const name = dir.slice(dir.lastIndexOf("/") + 1)
      if (!DYNAMIC.test(name)) continue
      const parent = dir.slice(0, dir.lastIndexOf("/"))
      const names = byParent.get(parent) ?? new Set<string>()
      names.add(name)
      byParent.set(parent, names)
    }

    const conflicts = [...byParent.entries()]
      .filter(([, names]) => names.size > 1)
      .map(([parent, names]) => `${relative(APP, parent) || "/"}: ${[...names].join(" vs ")}`)

    expect(conflicts, "two dynamic segment names under the same parent break the router at runtime").toEqual([])
  })

  it("does not shadow the comment routes under /api/posts", () => {
    const names = readdirSync(join(APP, "api", "posts")).filter((entry) =>
      statSync(join(APP, "api", "posts", entry)).isDirectory(),
    )
    expect(names).toEqual(["[slug]"])
  })
})
