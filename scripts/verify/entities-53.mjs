import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3210"
const token = execSync(`bash -lc 'set -a; . ./.env.local; set +a; node scripts/verify/mint-session.mjs support@otakunaija.name.ng'`, { cwd: process.cwd() }).toString()

const browser = await chromium.launch()
const results = []
for (const scheme of ["light", "dark"]) {
  for (const [w, h] of [[360, 740], [1280, 800]]) {
    const context = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: scheme })
    await context.addCookies([{ name: "otakunaija_session", value: token, domain: "127.0.0.1", path: "/" }])
    const page = await context.newPage()
    for (const [name, path] of [["entities", "/admin/entities"], ["new", "/admin/entities/new"], ["topics", "/topics"]]) {
      const response = await page.goto(BASE + path, { waitUntil: "domcontentloaded", timeout: 20000 })
      await page.waitForTimeout(600)
      const body = await page.locator("body").innerText()
      results.push({ scheme, w, name, status: response?.status(), ok: !/database update pending|not installed/i.test(body) })
      await page.screenshot({ path: `/tmp/shots53/${name}-${w}-${scheme}.png`, fullPage: false })
    }
    await context.close()
  }
}
console.log(JSON.stringify(results, null, 1))
await browser.close()
