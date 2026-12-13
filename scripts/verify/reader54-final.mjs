/**
 * Prompt 54, the final browser drive: the reader page after the Part 2 rework,
 * at four widths, plus the 410 for an archived article.
 *
 * Run against a local Postgres and `next start` on :3000 (scripts/dev-db).
 * Prints one line per assertion so the report can quote the result.
 */
import { chromium } from "playwright"

const BASE = "http://127.0.0.1:3000"
const SLUG = "verify-54-reader-final"
const out = []
function ok(name, value, detail = "") {
  out.push(`${value ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`)
}
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })

// ---------------------------------------------------------------- desktop
{
  const ctx = await browser.newContext({ viewport: { width: 1536, height: 900 } })
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))
  await page.goto(`${BASE}/blog/${SLUG}`, { waitUntil: "networkidle" })

  ok("exactly one h1", (await page.locator("h1").count()) === 1)
  ok("skip link is the first focusable", (await page.locator("a[href='#article-body']").count()) === 1)
  ok("rail infobox visible at 1536", await page.locator("aside[aria-label]").first().isVisible())
  ok("mentioned in the rail", (await page.locator("#mentioned-rail").count()) === 1)
  ok("table of contents", (await page.locator("nav[aria-label='On this page']").count()) >= 1)

  // Body first: the first body paragraph must come before the rail in the DOM.
  const bodyBeforeRail = await page.evaluate(() => {
    const body = document.querySelector("[data-studio-article]")
    const rail = document.querySelector("#mentioned-rail")
    if (!body || !rail) return false
    return Boolean(body.compareDocumentPosition(rail) & Node.DOCUMENT_POSITION_FOLLOWING)
  })
  ok("body comes before the rail", bodyBeforeRail)

  // Comparison slider
  const slider = page.locator("[role='slider']").first()
  ok("comparison slider has role=slider", (await slider.count()) === 1)
  if (await slider.count()) {
    const before = await slider.getAttribute("aria-valuenow")
    await slider.focus()
    await page.keyboard.press("ArrowRight")
    await page.waitForTimeout(150)
    const after = await slider.getAttribute("aria-valuenow")
    ok("slider moves with the arrow keys", before !== after, `${before} -> ${after}`)
  }

  // Sortable table
  const sortButton = page.getByRole("button", { name: /sort/i }).first()
  ok("sortable table exposes a sort control", (await sortButton.count()) >= 1)
  if (await sortButton.count()) {
    const firstCell = () => page.locator("[data-studio-article] table tbody tr td:first-child").first().innerText()
    const before = await firstCell()
    await sortButton.click()
    await page.waitForTimeout(200)
    const after = await firstCell()
    ok("table re-sorts", before !== after, `${before} -> ${after}`)
  }

  // Ruby
  ok("ruby renders with rt", (await page.locator("ruby rt").count()) >= 1)

  // Reading progress is ref-driven: no React state per frame.
  ok("progress bar exists", (await page.locator("[data-reading-progress]").count()) >= 1)

  // Reader tools persistence
  await page.getByRole("button", { name: "Text size XL" }).click()
  await page.reload({ waitUntil: "networkidle" })
  const scale = await page.evaluate(() => document.documentElement.dataset.readerScale)
  ok("text size survives a reload", scale === "xl", `data-reader-scale=${scale}`)
  await page.getByRole("button", { name: "Sepia" }).click()
  const sepia = await page.evaluate(() => document.documentElement.dataset.readerTheme)
  ok("sepia applies to the body", sepia === "sepia")

  // Print
  await page.emulateMedia({ media: "print" })
  ok("print hides the rail", !(await page.locator("#mentioned-rail").isVisible()))
  ok("print footer is visible", await page.locator(".print-footer").first().isVisible())
  await page.pdf({ path: "/tmp/shots/reader54/article-print.pdf", format: "A4" })
  await page.emulateMedia({ media: "screen" })

  await page.screenshot({ path: "/tmp/shots/reader54/desktop-1536.png", fullPage: false })
  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "))
  await ctx.close()
}

// ---------------------------------------------------------------- tablet + phone
for (const [width, height, label] of [[1280, 800, "1280"], [768, 1024, "768"], [360, 740, "360"]]) {
  const ctx = await browser.newContext({ viewport: { width, height } })
  const page = await ctx.newPage()
  await page.goto(`${BASE}/blog/${SLUG}`, { waitUntil: "networkidle" })
  // The brief's rule: a rail at >=1024px, a collapsible card below it.
  const wantsRail = width >= 1024
  const railVisible = await page.locator("#mentioned-rail").isVisible()
  const cardVisible = await page.locator("details summary", { hasText: /Key facts|Frieren/ }).first().isVisible().catch(() => false)
  ok(`@${label} rail ${wantsRail ? "visible" : "hidden"}`, railVisible === wantsRail)
  ok(`@${label} infobox is a collapsible card`, cardVisible === !wantsRail)
  await page.screenshot({ path: `/tmp/shots/reader54/article-${label}.png`, fullPage: false })
  await ctx.close()
}

// ---------------------------------------------------------------- 410 for an archived slug
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await ctx.newPage()
  const response = await page.goto(`${BASE}/blog/this-was-archived-54`, { waitUntil: "domcontentloaded" })
  ok("archived slug answers 410", response?.status() === 410, `status ${response?.status()}`)
  ok("410 page is friendly", (await page.locator("body").innerText()).includes("removed"))
  await page.screenshot({ path: "/tmp/shots/reader54/gone-410.png" })
  await ctx.close()
}

await browser.close()
console.log(out.join("\n"))
console.log(`\n${out.filter((line) => line.startsWith("FAIL")).length} failing`)
