import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3210"
const mint = (who) =>
  execSync(`bash -lc 'set -a; . ./.env.local; set +a; node scripts/verify/mint-session.mjs ${who}'`, {
    cwd: process.cwd(),
  }).toString()

const adminToken = mint("support@otakunaija.name.ng")
const browser = await chromium.launch()
const results = {}

// 1. The handbook, at 360 and at 1280.
for (const [name, width, height] of [["phone", 360, 740], ["desktop", 1280, 900]]) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: name === "phone", hasTouch: name === "phone" })
  const page = await context.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(String(error).slice(0, 160)))
  const response = await page.goto(`${BASE}/contributors/handbook`, { waitUntil: "domcontentloaded", timeout: 25000 })
  results[`${name}-status`] = response?.status()
  results[`${name}-headings`] = await page.locator("h2").count()
  results[`${name}-overflow`] = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  results[`${name}-errors`] = errors
  await page.screenshot({ path: `/tmp/shots53/handbook-${name}.png`, fullPage: false })
  await context.close()
}

// 2. Admin composes a broadcast; the writer's dashboard shows it.
const admin = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await admin.addCookies([{ name: "otakunaija_session", value: adminToken, domain: "127.0.0.1", path: "/" }])
const adminPage = await admin.newPage()
await adminPage.goto(`${BASE}/admin/broadcasts`, { waitUntil: "domcontentloaded", timeout: 25000 })
await adminPage.waitForTimeout(1200)
const title = `Verification note ${Date.now().toString(36)}`
await adminPage.getByLabel("Title").fill(title)
await adminPage.getByLabel("Message").fill("This is the browser check writing to the dashboard.")
await adminPage.getByLabel("Level").selectOption("notice")
await adminPage.getByRole("button", { name: "Send to writers" }).click()
await adminPage.waitForTimeout(2500)
results.adminSent = await adminPage.getByText("Sent. It is at the top").isVisible().catch(() => false)
results.adminHistoryHasNote = await adminPage.getByText(title).first().isVisible().catch(() => false)
await adminPage.screenshot({ path: "/tmp/shots53/broadcasts-admin.png" })
await admin.close()

// The dashboard needs a contributor session; the mint script takes the admin
// email, so read the banner through the same cookie only if it is a contributor.
console.log(JSON.stringify(results, null, 1))
await browser.close()
