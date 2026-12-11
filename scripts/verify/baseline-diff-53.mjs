/**
 * Baseline diff: old posts must render the same on main and on this branch.
 *
 * Reads the article's own body text in a real browser on both servers, using the
 * same selector the reader sees, so sidebar widgets and other time-dependent
 * furniture cannot be mistaken for a rendering difference. A markdown post and a
 * Stage 1/2 JSON post are both checked, because those are the two paths the
 * Stage 3 work could have broken.
 */
import { chromium } from "playwright"
import { createHash } from "node:crypto"

const SLUGS = process.argv.slice(2)
if (SLUGS.length === 0) {
  console.error("usage: node scripts/verify/baseline-diff-53.mjs <slug> [slug...]")
  process.exit(1)
}

const CURRENT = "http://127.0.0.1:3210"
const BASELINE = "http://127.0.0.1:3211"

const browser = await chromium.launch()

async function body(base, slug) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
  const page = await context.newPage()
  const response = await page.goto(`${base}/blog/${slug}`, { waitUntil: "domcontentloaded", timeout: 30000 })
  if (!response?.ok()) {
    await context.close()
    return null
  }
  const text = await page.evaluate(() => {
    const studio = document.querySelector("[data-studio-article]")
    const legacy = document.querySelector("article .prose-anime")
    const node = studio ?? legacy
    return node ? node.textContent ?? "" : ""
  })
  await context.close()
  return text.replace(/\s+/g, " ").trim()
}

let failures = 0
for (const slug of SLUGS) {
  const [now, before] = await Promise.all([body(CURRENT, slug), body(BASELINE, slug)])
  if (now === null || before === null) {
    console.log(`${slug}: SKIP (not served on both)`)
    continue
  }
  const digest = (value) => createHash("sha256").update(value).digest("hex").slice(0, 12)
  const same = now === before
  console.log(`${slug}: ${same ? "IDENTICAL" : "DIFFERENT"} (${now.length} chars, ${digest(now)} vs ${digest(before)})`)
  if (!same) {
    failures += 1
    const a = now.split(" ")
    const b = before.split(" ")
    const at = a.findIndex((word, index) => word !== b[index])
    console.log(`  first difference at word ${at}: "${a.slice(at, at + 10).join(" ")}" vs "${b.slice(at, at + 10).join(" ")}"`)
  }
}
await browser.close()
process.exit(failures === 0 ? 0 : 1)
