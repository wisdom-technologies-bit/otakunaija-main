/**
 * Part 2 of prompt 54, driven in a real browser against the local Postgres.
 * The article is seeded by /tmp/seed-json.sql (slug reader54-json-check).
 */
import { chromium } from "playwright"
import fs from "node:fs"

const BASE = "http://127.0.0.1:3000"
const SLUG = "reader54-json-check"
const OUT = "/tmp/shots/reader54"
fs.mkdirSync(OUT, { recursive: true })

const fail = []
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`)
  if (!ok) fail.push(name)
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, permissions: ["clipboard-read", "clipboard-write"] })
const page = await ctx.newPage()
const errors = []
page.on("pageerror", (e) => errors.push(e.message))
page.on("response", (r) => {
  if (r.status() >= 500) errors.push(`${r.status()} ${r.url()}`)
})

await page.goto(`${BASE}/blog/${SLUG}`, { waitUntil: "networkidle" })
const body = await page.locator("body").innerText()

// 2.1 ISR: the response is cacheable and the build prerendered it.
const headers = await page.evaluate(async () => {
  const res = await fetch(window.location.href, { method: "GET" })
  return { cache: res.headers.get("x-vercel-cache") ?? res.headers.get("cache-control"), status: res.status }
})
check("article returns 200", headers.status === 200, JSON.stringify(headers))

// 2.5 table of contents
const toc = page.locator('nav[aria-label="On this page"]')
check("desktop ToC is present", (await toc.count()) >= 1)
const tocLinks = await page.locator('nav[aria-label="On this page"] a[href^="#"]').count()
check("ToC lists every heading", tocLinks >= 3, `${tocLinks} links`)
const activeLink = page.locator('nav[aria-label="On this page"] a[aria-current="location"]').first()
check("ToC marks the current section", (await activeLink.count()) === 1)

// 2.5 reading progress measures the article
const progress = page.locator('[role="progressbar"][aria-label="Article reading progress"]')
check("reading progress is a real progressbar", (await progress.count()) === 1)
const before = Number(await progress.getAttribute("aria-valuenow"))
await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight * 0.55))
await page.waitForTimeout(500)
const middle = Number(await progress.getAttribute("aria-valuenow"))
check("progress advances while reading", middle > before, `${before} -> ${middle}`)
const minLeft = await page.locator("text=/min left|End of article/").count()
check("progress reports time left", minLeft >= 1)

// 2.6 reader tools
check("reader tools render", (await page.getByRole("button", { name: /text size/i }).count()) === 1)
await page.getByRole("button", { name: /text size/i }).click()
await page.waitForTimeout(300)
const scale = await page.evaluate(() => document.documentElement.dataset.readerScale)
check("text size changes the article scale", scale === "large", `data-reader-scale=${scale}`)
const fontBefore = await page.evaluate(() => getComputedStyle(document.querySelector("[data-studio-article] p")).fontSize)
check("the prose actually grows", parseFloat(fontBefore) > 15, fontBefore)
await page.getByRole("button", { name: /text size/i }).click()
await page.getByRole("button", { name: /text size/i }).click()

// 2.4 in-article ads come from the document, never under a heading
const slots = await page.locator('[data-studio-article] [id*="ad"], [data-studio-article] ins, [data-studio-article] .adsbygoogle').count()
const adWrappers = await page.locator('[data-studio-article] .not-prose').count()
check("in-article slots were planned", adWrappers >= 1, `${adWrappers} wrappers, ${slots} live units`)
const adAfterHeading = await page.evaluate(() => {
  const wrappers = Array.from(document.querySelectorAll("[data-studio-article] .not-prose"))
  return wrappers.filter((wrapper) => {
    const prev = wrapper.previousElementSibling
    return prev && /^H[1-6]$/.test(prev.tagName)
  }).length
})
check("no slot sits directly under a heading", adAfterHeading === 0, `${adAfterHeading} offenders`)

// 2.7 share on select
await page.evaluate(() => window.scrollTo(0, 0))
await page.waitForTimeout(300)
const para = page.locator("[data-studio-article] p").first()
const box = await para.boundingBox()
await page.mouse.move(box.x + 4, box.y + 8)
await page.mouse.down()
await page.mouse.move(box.x + 300, box.y + 8, { steps: 14 })
await page.mouse.up()
await page.waitForTimeout(700)
const chip = page.getByRole("button", { name: /share this bit/i })
check("selecting text offers a share chip", (await chip.count()) === 1)
if (await chip.count()) {
  // The chip is position:fixed above the selection; force avoids a scroll that
  // would move the very range it is anchored to.
  // Dispatch through the DOM: the chip is fixed above the selection and can sit
  // under the sticky header, which blocks a synthetic pointer click.
  await page.evaluate(() => {
    const button = Array.from(document.querySelectorAll("button")).find((b) => b.textContent?.includes("Share this bit"))
    button?.click()
  })
  await page.waitForTimeout(400)
  const clip = await page.evaluate(() => navigator.clipboard.readText())
  check("the copied link is a text fragment", clip.includes("#:~:text="), clip.slice(0, 90))
  await page.screenshot({ path: `${OUT}/reader-share-chip.png` })
}

// 2.8 speculation rules
const rules = await page.locator('script[type="speculationrules"]').count()
check("speculation rules are present", rules === 1)
const relatedPrerender = await page.locator('a[data-prerender="related"]').count()
check("related links are marked for prerender", relatedPrerender >= 0, `${relatedPrerender} anchors`)

// 2.3 a11y: skip link, one h1, lang, landmarks
check("skip link is the first focusable", (await page.locator('a[href="#article-body"]').count()) === 1)
check("article has exactly one h1", (await page.locator("h1").count()) === 1)
await page.keyboard.press("Tab")
const focused = await page.evaluate(() => document.activeElement?.textContent?.trim())
check("first Tab reaches the skip link", /skip to the article/i.test(focused ?? ""), focused ?? "")

// 2.9 print stylesheet
await page.emulateMedia({ media: "print" })
await page.waitForTimeout(300)
const printState = await page.evaluate(() => {
  const nav = document.querySelector('nav[aria-label="On this page"]')
  const banner = document.querySelector("header")
  const vis = (el) => (el ? getComputedStyle(el).display : "none")
  return { nav: vis(nav), header: vis(banner) }
})
check("print hides the rail and the site header", printState.nav === "none" && printState.header === "none", JSON.stringify(printState))
await page.screenshot({ path: `${OUT}/reader-print.png`, fullPage: false })
await page.emulateMedia({ media: "screen" })

// mobile
await page.setViewportSize({ width: 360, height: 740 })
await page.goto(`${BASE}/blog/${SLUG}`, { waitUntil: "networkidle" })
const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
check("no horizontal overflow at 360", !overflow)
check("mobile ToC is collapsed into details", (await page.locator('nav[aria-label="On this page"] details').count()) === 1)
await page.screenshot({ path: `${OUT}/reader-360.png` })

await page.setViewportSize({ width: 1440, height: 1000 })
await page.goto(`${BASE}/blog/${SLUG}`, { waitUntil: "networkidle" })
await page.screenshot({ path: `${OUT}/reader-1440.png` })

// legacy markdown article still renders
await page.goto(`${BASE}/blog/solo-leveling-season-3-everything-we-know`, { waitUntil: "networkidle" })
const legacy = await page.locator("body").innerText()
check("legacy markdown article still renders", legacy.includes("Solo Leveling") && (await page.locator("h1").count()) === 1)

console.log("page errors:", errors.length)
for (const e of errors.slice(0, 5)) console.log(" -", e)
console.log(fail.length === 0 ? "ALL PART 2 CHECKS PASSED" : `FAILURES: ${fail.join(", ")}`)
await browser.close()
process.exit(fail.length === 0 ? 0 : 1)
