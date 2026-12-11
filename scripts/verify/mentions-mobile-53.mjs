import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3210"
const token = execSync(`bash -lc 'set -a; . ./.env.local; set +a; node scripts/verify/mint-session.mjs support@otakunaija.name.ng'`, { cwd: process.cwd() }).toString()

const browser = await chromium.launch()
const results = {}

// Phone: [[ must open the picker as a bottom sheet, not a panel under the keyboard.
const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, hasTouch: true, isMobile: true })
await phone.addCookies([{ name: "otakunaija_session", value: token, domain: "127.0.0.1", path: "/" }])
const page = await phone.newPage()
await page.goto(`${BASE}/admin/posts/new`, { waitUntil: "domcontentloaded", timeout: 25000 })
await page.waitForTimeout(2500)
const editor = page.locator('[contenteditable="true"][aria-label="Article body"]')
await editor.waitFor({ timeout: 20000 })
await editor.click()
await page.keyboard.type("Test ")
await page.keyboard.type("[[")
await page.waitForTimeout(900)
const dialog = page.locator('[role="dialog"][aria-label="Insert an entity mention"]')
results.sheetVisible = await dialog.isVisible().catch(() => false)
results.sheetBottom = await dialog.evaluate((node) => Math.round(node.getBoundingClientRect().bottom)).catch(() => null)
results.viewportHeight = 740
await page.screenshot({ path: "/tmp/shots53/picker-mobile.png" })
await page.keyboard.press("Escape")
results.closedOnEscape = !(await dialog.isVisible().catch(() => false))
await phone.close()

// Reader: no editor JavaScript on the article page.
const reader = await browser.newContext({ viewport: { width: 1280, height: 800 } })
const rpage = await reader.newPage()
await rpage.goto(`${BASE}/blog/mention-reader-check`, { waitUntil: "domcontentloaded", timeout: 25000 })
const html = await rpage.content()
results.readerHasEditorJs = /tiptap|prosemirror/i.test(html)
results.readerLink = await rpage.locator('a.entity-mention[href^="/topics/"]').count()
await reader.close()

console.log(JSON.stringify(results, null, 1))
await browser.close()
