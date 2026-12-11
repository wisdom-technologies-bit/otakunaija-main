import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3210"
const token = execSync(
  `bash -lc 'set -a; . ./.env.local; set +a; node scripts/verify/mint-contributor.mjs 1 1'`,
  { cwd: process.cwd() },
).toString()

const browser = await chromium.launch()
const results = {}
for (const [name, width, height] of [["phone", 360, 740], ["desktop", 1280, 900]]) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: name === "phone", hasTouch: name === "phone" })
  await context.addCookies([{ name: "otakunaija_contributor", value: token, domain: "127.0.0.1", path: "/" }])
  const page = await context.newPage()
  const response = await page.goto(`${BASE}/contributor`, { waitUntil: "domcontentloaded", timeout: 25000 })
  await page.waitForTimeout(1500)
  results[`${name}-status`] = response?.status()
  const banner = page.locator('aside[role="status"], aside[role="alert"]').first()
  results[`${name}-bannerVisible`] = await banner.isVisible().catch(() => false)
  results[`${name}-bannerText`] = results[`${name}-bannerVisible`]
    ? (await banner.innerText()).replace(/\n/g, " | ").slice(0, 110)
    : null
  results[`${name}-overflow`] = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  await page.screenshot({ path: `/tmp/shots53/banner-${name}.png` })
  await context.close()
}
console.log(JSON.stringify(results, null, 1))
await browser.close()
