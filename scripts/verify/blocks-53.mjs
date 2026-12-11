import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3210"
const token = execSync(`bash -lc 'set -a; . ./.env.local; set +a; node scripts/verify/mint-session.mjs support@otakunaija.name.ng'`, { cwd: process.cwd() }).toString()

const browser = await chromium.launch()
const results = {}
for (const [name, width, height] of [["desktop", 1280, 900], ["phone", 360, 740]]) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: name === "phone", hasTouch: name === "phone" })
  await context.addCookies([{ name: "otakunaija_session", value: token, domain: "127.0.0.1", path: "/" }])
  const page = await context.newPage()
  await page.goto(`${BASE}/admin/posts/new`, { waitUntil: "domcontentloaded", timeout: 25000 })
  await page.waitForTimeout(2500)
  const editor = page.locator('[contenteditable="true"][aria-label="Article body"]')
  await editor.waitFor({ timeout: 20000 })
  await editor.click()

  // Insert each block through the slash palette, as a writer would.
  for (const [command, check] of [
    ["infobox", 'input[aria-label="Fact box title title"]'],
    ["timeline", 'input[aria-label="Timeline title title"]'],
    ["comparison", 'input[aria-label="Comparison title title"]'],
  ]) {
    await page.keyboard.press("Enter")
    await page.keyboard.type(`/${command}`)
    await page.waitForTimeout(500)
    const option = page.locator('[role="option"]').first()
    const visible = await option.isVisible().catch(() => false)
    if (visible) await option.click()
    else await page.keyboard.press("Enter")
    await page.waitForTimeout(600)
    results[`${name}-${command}`] = await page.locator(check).isVisible().catch(() => false)
  }

  // Edit the infobox: type into the first row.
  const label = page.locator('input[aria-label="Row 1 label"]').first()
  if (await label.isVisible().catch(() => false)) {
    await label.fill("Studio")
    await page.locator('input[aria-label="Row 1 value"]').first().fill("Madhouse")
    results[`${name}-infobox-edited`] = (await label.inputValue()) === "Studio"
  }

  await page.screenshot({ path: `/tmp/shots53/blocks-${name}.png`, fullPage: false })
  await context.close()
}
console.log(JSON.stringify(results, null, 1))
await browser.close()
