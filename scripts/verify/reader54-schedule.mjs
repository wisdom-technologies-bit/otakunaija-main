/** Drives the schedule and embargo picker on the admin review screen. */
import { chromium } from "playwright"
const [cookie, id] = process.argv.slice(2)
const base = "http://127.0.0.1:3000"
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
await ctx.addCookies([{ name: "otakunaija_session", value: cookie, domain: "127.0.0.1", path: "/" }])
const page = await ctx.newPage()
await page.goto(`${base}/admin/submissions/${id}`, { waitUntil: "networkidle" })
if (page.url().includes("/admin/login")) { console.log("FAIL signed out"); process.exit(1) }
const hasSchedule = await page.getByText("Schedule", { exact: true }).first().isVisible()
const hasEmbargo = await page.getByText("Embargo", { exact: true }).first().isVisible()
await page.getByLabel("Publish date").fill("2026-12-20")
await page.getByLabel("Publish time").fill("09:30")
await page.waitForTimeout(300)
const preview = (await page.locator("p[aria-live='polite']").first().innerText()).trim()
console.log("schedule:", hasSchedule, "embargo:", hasEmbargo)
console.log("preview:", preview)
console.log(preview.includes("08:30") && preview.includes("UTC") ? "OK utc shown" : "FAIL utc")
await page.screenshot({ path: "/tmp/shot-p4-picker.png", fullPage: false })
await browser.close()
