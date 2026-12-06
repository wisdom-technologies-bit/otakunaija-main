/**
 * A `"use server"` module may only export async functions.
 *
 * Next fails the production build with "A 'use server' file can only export
 * async functions, found object" if a value, schema or array is exported from
 * one. That error only appears during page-data collection, which needs a
 * database, so it can pass every local check and still break the deploy. This
 * test catches the whole class without a build.
 */

import { readdirSync, readFileSync, statSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"

const ROOT = join(import.meta.dirname, "..", "..")

function walk(dir: string, out: string[] = []): string[] {
  for (const entry of readdirSync(join(ROOT, dir))) {
    const rel = join(dir, entry)
    const full = join(ROOT, rel)
    if (statSync(full).isDirectory()) walk(rel, out)
    else if (/\.(ts|tsx)$/.test(entry) && !entry.includes(".test.")) out.push(rel)
  }
  return out
}

const USE_SERVER_FILES = ["app", "lib", "components"]
  .flatMap((dir) => walk(dir))
  .filter((file) => /^\s*["']use server["']/.test(readFileSync(join(ROOT, file), "utf8")))

describe('"use server" modules', () => {
  it("exist (the scan is actually finding them)", () => {
    expect(USE_SERVER_FILES.length).toBeGreaterThan(3)
  })

  for (const file of USE_SERVER_FILES) {
    it(`${file} exports only async functions`, () => {
      const source = readFileSync(join(ROOT, file), "utf8")
      const offenders: string[] = []

      for (const line of source.split("\n")) {
        const match = /^export\s+(.*)$/.exec(line.trim())
        if (!match) continue
        const rest = match[1]
        // Types, interfaces and re-exported types are erased at compile time.
        if (/^(type|interface)\b/.test(rest)) continue
        if (/^type\s*\{/.test(rest)) continue
        // The one allowed value form.
        if (/^(async\s+function|default\s+async\s+function)\b/.test(rest)) continue
        offenders.push(line.trim())
      }

      expect(offenders, `${file} exports a value from a "use server" module`).toEqual([])
    })
  }
})
