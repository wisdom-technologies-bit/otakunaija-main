import { chromium } from "playwright"

const BASE = "http://127.0.0.1:3210"
const browser = await chromium.launch()
const results = {}

// Desktop: hovering a mention shows the card.
const desktop = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await desktop.newPage()
const errors = []
page.on("pageerror", (error) => errors.push(String(error).slice(0, 200)))
await page.goto(`${BASE}/blog/hover-reader-check`, { waitUntil: "domcontentloaded", timeout: 25000 })
const link = page.locator('a.entity-mention').first()
await link.waitFor({ timeout: 15000 })
await link.hover()
await page.waitForTimeout(1500)
const card = page.locator('div[aria-hidden="true"]:has-text("Open the topic page")')
results.cardVisible = await card.isVisible().catch(() => false)
results.cardText = results.cardVisible ? (await card.innerText()).replace(/\n/g, " | ").slice(0, 120) : null
await page.screenshot({ path: "/tmp/shots53/hover-card.png" })

// Keyboard: focus shows it, Escape hides it.
await page.mouse.move(0, 0)
await page.waitForTimeout(400)
await link.focus()
await page.waitForTimeout(1200)
results.cardOnFocus = await card.isVisible().catch(() => false)
await page.keyboard.press("Escape")
await page.waitForTimeout(300)
results.cardClosedOnEscape = !(await card.isVisible().catch(() => false))
results.errors = errors
await desktop.close()

// Phone: no hover, no card, and the link still navigates.
const phone = await browser.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true })
const mobile = await phone.newPage()
await mobile.goto(`${BASE}/blog/hover-reader-check`, { waitUntil: "domcontentloaded", timeout: 25000 })
await mobile.waitForTimeout(1500)
results.mobileCardCount = await mobile.locator('div[aria-hidden="true"]:has-text("Open the topic page")').count()
const mention = mobile.locator('a.entity-mention').first()
results.mobileLinkHref = await mention.getAttribute("href")
await phone.close()

console.log(JSON.stringify(results, null, 1))
await browser.close()
