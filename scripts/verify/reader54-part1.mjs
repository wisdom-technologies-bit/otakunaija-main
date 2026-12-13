/**
 * Part 1 of prompt 54, driven in a real browser against the local Postgres.
 * Screenshots land in /tmp/shots/reader54.
 */
import { chromium } from "playwright"
import fs from "node:fs"

const BASE = "http://127.0.0.1:3000"
const OUT = "/tmp/shots/reader54"
fs.mkdirSync(OUT, { recursive: true })

const errors = []
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await ctx.newPage()
page.on("pageerror", (e) => errors.push(`pageerror ${e.message}`))
page.on("response", (r) => { if (r.status() >= 400) errors.push(`${r.status()} ${r.url()}`) })
page.on("console", (m) => {
  if (m.type() === "error" && !m.text().includes("Failed to load resource")) errors.push(`console ${m.text().slice(0, 180)}`)
})

async function shot(path, name, w = 1280, h = 900) {
  await page.setViewportSize({ width: w, height: h })
  const res = await page.goto(BASE + path, { waitUntil: "networkidle", timeout: 60000 })
  await page.screenshot({ path: `${OUT}/${name}.png` })
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
  const h1 = await page.locator("h1").count()
  console.log(`${name}: ${res.status()} overflow=${overflow} h1=${h1}`)
  return res.status()
}

await shot("/contributors/handbook", "handbook-index-1280")
await shot("/contributors/handbook", "handbook-index-360", 360, 740)
await shot("/contributors/handbook/start-the-article", "handbook-page-1280")
await shot("/contributors/handbook/start-the-article", "handbook-page-360", 360, 740)
await shot("/contributors/handbook/start-the-article", "handbook-page-768", 768, 1024)

// feedback widget
await page.setViewportSize({ width: 1280, height: 900 })
await page.goto(BASE + "/contributors/handbook/start-the-article", { waitUntil: "networkidle" })
const noBtn = page.getByRole("button", { name: "Not really" })
if (await noBtn.count()) {
  await noBtn.first().click()
  await page.waitForTimeout(300)
  await page.locator("textarea").first().fill("The images section needs a screenshot.")
  await page.getByRole("button", { name: /^Send$/ }).first().click()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: `${OUT}/handbook-feedback-sent.png` })
  console.log("feedback:", (await page.locator("body").innerText()).includes("Thank") ? "acknowledged" : "no ack")
} else {
  console.log("feedback: widget not found")
}

// admin login
await page.setViewportSize({ width: 1280, height: 900 })
await page.goto(BASE + "/admin/login", { waitUntil: "networkidle" })
await page.fill('input[type="email"], input[name="email"]', "support@otakunaija.name.ng")
await page.fill('input[type="password"], input[name="password"]', "local-admin-pass")
await page.click('button[type="submit"]')
await page.waitForTimeout(3000)
console.log("after login:", page.url())

await shot("/admin/studio/handbook", "admin-handbook-list-1280")
await shot("/admin/studio/handbook/start-the-article", "admin-handbook-edit-1280")
await shot("/admin/studio/handbook/feedback", "admin-handbook-feedback-1280")
await shot("/admin/broadcasts", "admin-broadcasts-1280")

// edit a handbook page and save
await page.goto(BASE + "/admin/studio/handbook/start-the-article", { waitUntil: "networkidle" })
await page.waitForTimeout(1500)
const editable = page.locator('[contenteditable="true"]').first()
if (await editable.count()) {
  await editable.click()
  await page.keyboard.press("End")
  await page.keyboard.type(" (edited in verification)")
  const save = page.getByRole("button", { name: /save/i }).first()
  await save.click()
  await page.waitForTimeout(2500)
  await page.screenshot({ path: `${OUT}/admin-handbook-saved.png` })
  const body = await page.locator("body").innerText()
  console.log("handbook save:", /saved|published/i.test(body) ? "confirmed" : "no confirmation text")
}

console.log("ERRORS:", errors.length)
for (const e of errors.slice(0, 10)) console.log(" -", e)
await browser.close()
