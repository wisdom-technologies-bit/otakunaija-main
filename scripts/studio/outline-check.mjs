/**
 * Browser proof for Prompt 52, 2.4 (outline and section reorder).
 *
 *   STUDIO_TEST_BASE_URL=http://127.0.0.1:3000 STUDIO_TEST_TOKEN=... node scripts/studio/outline-check.mjs
 *
 * Uses the real editor: the outline is read from the live document, and a move
 * is asserted by reading the document back out of ProseMirror.
 */
import { chromium } from "playwright"

const BASE = process.env.STUDIO_TEST_BASE_URL ?? "http://127.0.0.1:3000"
const TOKEN = process.env.STUDIO_TEST_TOKEN ?? ""
const DRAFT = Number(process.env.STUDIO_TEST_DRAFT ?? "1")

if (!TOKEN) {
  console.error("Set STUDIO_TEST_TOKEN to a contributor cookie value.")
  process.exit(1)
}

const results = []
const check = (name, pass, detail = "") => {
  results.push({ name, pass })
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`)
}

const browser = await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] })

async function run(viewport, label) {
  const context = await browser.newContext({ viewport })
  await context.addCookies([{ name: "otakunaija_contributor", value: TOKEN, domain: "127.0.0.1", path: "/" }])
  const page = await context.newPage()
  await page.goto(`${BASE}/contributor/articles/${DRAFT}/edit`, { waitUntil: "networkidle" })
  await page.waitForSelector(".ProseMirror", { timeout: 20000 })
  await page.waitForTimeout(600)

  // Build a document with two known sections, typed into the real editor.
  await page.locator(".ProseMirror").click()
  await page.keyboard.press("Control+a")
  await page.keyboard.press("Delete")
  await page.keyboard.type("Opening words")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Alpha")
  await page.keyboard.press("Control+Alt+2")
  await page.waitForTimeout(150)
  await page.keyboard.press("Enter")
  await page.keyboard.type("alpha body")
  await page.keyboard.press("Enter")
  await page.keyboard.type("Beta")
  await page.keyboard.press("Control+Alt+2")
  await page.waitForTimeout(150)
  await page.keyboard.press("Enter")
  await page.keyboard.type("beta body")
  await page.waitForTimeout(400)

  await page.getByRole("tab", { name: "Outline" }).click()
  await page.waitForTimeout(300)
  const rows = await page.locator("ol li").count()
  const titles = await page.locator("ol li button:first-child span:first-child").allTextContents()
  check(`${label}: the outline lists every section`, rows >= 3, `${rows} rows: ${titles.join(" | ")}`)

  // Move Beta above Alpha with the keyboard-reachable button. The editor pane is
  // not mounted while the outline is showing, so the document is read back on
  // the Write pane afterwards.
  const orderBefore = await page.locator("ol li button:first-child span:first-child").allTextContents()
  await page.getByRole("button", { name: "Move Beta up" }).click()
  await page.waitForTimeout(500)
  const orderAfter = await page.locator("ol li button:first-child span:first-child").allTextContents()
  check(`${label}: "move up" reorders the outline`, orderAfter.join(">") === "Opening>Beta>Alpha", `${orderBefore.join(">")} -> ${orderAfter.join(">")}`)

  await page.getByRole("tab", { name: "Write" }).click()
  await page.waitForTimeout(400)
  const after = await page.evaluate(() => document.querySelector(".ProseMirror")?.textContent ?? "")
  const betaFirst = after.indexOf("Beta") < after.indexOf("Alpha")
  check(`${label}: the real document moved too`, betaFirst, after.replace(/\s+/g, " ").slice(0, 70))
  check(`${label}: the moved section keeps its body`, /Beta\s*beta body/.test(after.replace(/\s+/g, " ")), after.replace(/\s+/g, " ").slice(0, 70))

  await page.getByRole("tab", { name: "Outline" }).click()
  await page.waitForTimeout(300)

  // The opening words stay pinned: no up button on that row.
  const openingUp = await page.getByRole("button", { name: /Move Opening up/ }).count()
  check(`${label}: the opening words cannot be moved`, openingUp === 0)

  // A section heading jumps the caret into the document.
  await page.getByRole("button", { name: /^Beta/ }).click()
  await page.waitForTimeout(300)
  const caretNearBeta = await page.evaluate(() => {
    const selection = window.getSelection()
    const node = selection?.anchorNode
    if (!node) return false
    const element = node.nodeType === 1 ? node : node.parentElement
    const heading = element?.closest("h2, h3")
    if (heading) return (heading.textContent ?? "").includes("Beta")
    // A NodeSelection lands on the ProseMirror root; the caret offset then points
    // at the heading, so fall back to the block that follows the selection.
    const pm = document.querySelector(".ProseMirror")
    const offset = selection?.anchorOffset ?? 0
    const blocks = Array.from(pm?.children ?? [])
    return (blocks[offset]?.textContent ?? "").includes("Beta") || (blocks[offset - 1]?.textContent ?? "").includes("Beta")
  })
  check(`${label}: clicking a section jumps to it`, caretNearBeta)

  await page.screenshot({ path: `/tmp/outline-${viewport.width}.png` })
  await context.close()
}

await run({ width: 1280, height: 800 }, "desktop")
await run({ width: 360, height: 740 }, "360x740")

await browser.close()
const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length === 0 ? 0 : 1)
