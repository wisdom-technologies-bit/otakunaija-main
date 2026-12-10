import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3210"
const token = execSync(`bash -lc 'set -a; . ./.env.local; set +a; node scripts/verify/mint-session.mjs support@otakunaija.name.ng'`, { cwd: process.cwd() }).toString()

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await context.addCookies([{ name: "otakunaija_session", value: token, domain: "127.0.0.1", path: "/" }])
const page = await context.newPage()

// A real entity to mention, created through the API-free path: pick one that exists.
const list = await page.goto(`${BASE}/api/entities/terms`)
const terms = await list.json()
const entity = terms.entities?.[0]
console.log("entity for test:", entity?.name, entity?.id, entity?.status)

// Open the studio editor for a new admin post.
const response = await page.goto(`${BASE}/admin/posts/new`, { waitUntil: "domcontentloaded", timeout: 25000 })
console.log("new post status", response?.status())
await page.waitForTimeout(2500)

const editor = page.locator('[contenteditable="true"][aria-label="Article body"]')
await editor.waitFor({ timeout: 20000 })
await editor.click()
await page.keyboard.type("A test of mentions. ")
await page.keyboard.type("@")
await page.waitForTimeout(800)
const pickerVisible = await page.locator('[role="listbox"]').count()
const sheetOrList = await page.locator('[role="dialog"], [role="listbox"]').first().isVisible().catch(() => false)
await page.screenshot({ path: "/tmp/shots53/picker-open.png" })

// Choose the first result with the keyboard, as a writer would.
await page.keyboard.press("ArrowDown")
await page.keyboard.press("Enter")
await page.waitForTimeout(600)
const html = await editor.innerHTML()
const inserted = /data-entity-mention="\d+"/.test(html)
const caretAfter = await page.evaluate(() => {
  const selection = window.getSelection()
  return selection ? selection.toString() : ""
})
await page.screenshot({ path: "/tmp/shots53/mention-inserted.png" })

console.log(JSON.stringify({ pickerVisible, sheetOrList, inserted, caretAfter, snippet: html.slice(0, 400) }, null, 1))
await browser.close()
