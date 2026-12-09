#!/usr/bin/env node
/**
 * Old-post regression check.
 *
 * A markdown post must render EXACTLY as it did before the writing studio. This
 * extracts the article body container (`div.prose-anime`) from the live page and
 * compares it with the fixture captured from `main` before any studio change.
 *
 *   node scripts/dev-db/compare-old-post.mjs <base-url>
 *
 * Exit code 0 = identical, 1 = changed (prints the first difference).
 */
import { readFile } from "node:fs/promises"
import { resolve } from "node:path"

const BASE = process.argv[2] ?? "http://127.0.0.1:3000"

/** Extracts the inner HTML of the first <div class="... prose-anime ...">. */
export function extractProse(html) {
  // Attributes come before `class` on the article div, so match the class
  // anywhere in the opening tag rather than assuming it comes first.
  const marker = /<div[^>]*class="[^"]*\bprose-anime\b[^"]*"[^>]*>/.exec(html)
  if (!marker) return null
  const start = marker.index + marker[0].length
  const tagRe = /<(\/?)div\b[^>]*>/g
  tagRe.lastIndex = start
  let depth = 1
  let match
  while ((match = tagRe.exec(html))) {
    depth += match[1] === "/" ? -1 : 1
    if (depth === 0) return html.slice(start, match.index)
  }
  return null
}

/** Removes build-hash noise so the comparison is about markup, not chunk names. */
function normalise(html) {
  return html
    .replace(/\s+/g, " ")
    .replace(/<!--[\s\S]*?-->/g, "")
    .trim()
}

const CASES = [
  { slug: "solo-leveling-season-3-everything-we-know", fixture: "tests/baseline/old-post-prose.html" },
  { slug: "best-shonen-anime-for-beginners", fixture: "tests/baseline/old-post-2-prose.html" },
]

let failures = 0
for (const testCase of CASES) {
  const response = await fetch(`${BASE}/blog/${testCase.slug}`)
  if (!response.ok) {
    console.error(`FAIL ${testCase.slug}: HTTP ${response.status}`)
    failures += 1
    continue
  }
  const live = extractProse(await response.text())
  const expected = normalise(await readFile(resolve(testCase.fixture), "utf8"))
  const actual = normalise(live ?? "")
  if (actual === expected) {
    console.log(`ok   ${testCase.slug} (${actual.length} bytes identical)`)
    continue
  }
  failures += 1
  let i = 0
  while (i < Math.min(actual.length, expected.length) && actual[i] === expected[i]) i += 1
  console.error(`FAIL ${testCase.slug}: differs at byte ${i}`)
  console.error(`  expected: ...${expected.slice(Math.max(0, i - 60), i + 90)}`)
  console.error(`  actual:   ...${actual.slice(Math.max(0, i - 60), i + 90)}`)
}

process.exit(failures === 0 ? 0 : 1)
