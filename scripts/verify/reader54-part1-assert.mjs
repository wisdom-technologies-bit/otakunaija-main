/**
 * Part 1 assertions in a real browser: what is on the screen, measured.
 * Screenshots are a record; these checks are the evidence.
 */
import { chromium } from "playwright"

const BASE = "http://127.0.0.1:3000"
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await ctx.newPage()
const fail = []
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`)
  if (!ok) fail.push(name)
}

// --- public handbook -------------------------------------------------------
await page.goto(BASE + "/contributors/handbook", { waitUntil: "networkidle" })
const links = await page.locator('a[href^="/contributors/handbook/"]').count()
check("handbook index lists pages", links >= 10, `${links} links`)
check("handbook index has one h1", (await page.locator("h1").count()) === 1)

await page.goto(BASE + "/contributors/handbook/start-the-article", { waitUntil: "networkidle" })
const body = await page.locator("body").innerText()
check("page shows Last updated", /Last updated/i.test(body))
check("page shows the helpful widget", /Was this helpful/i.test(body))
check("page has an in-page nav", /On this page|Sections/i.test(body))
const paras = await page.locator("main p, article p").count()
check("page renders prose", paras > 3, `${paras} paragraphs`)
const measure = await page.evaluate(() => {
  const p = document.querySelector("article p, main p")
  return p ? getComputedStyle(p).maxWidth : "none"
})
console.log("   paragraph max-width:", measure)

// feedback round trip
await page.getByRole("button", { name: "Not really" }).click()
await page.locator("textarea").first().fill("Screenshots for the images section, please.")
await page.getByRole("button", { name: /^Send$/ }).click()
await page.waitForTimeout(1500)
check("feedback is acknowledged", /Thank|thanks/i.test(await page.locator("body").innerText()))

// mobile
await page.setViewportSize({ width: 360, height: 740 })
await page.goto(BASE + "/contributors/handbook/start-the-article", { waitUntil: "networkidle" })
const overflowMobile = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)
check("handbook has no horizontal overflow at 360", !overflowMobile)

// --- admin ----------------------------------------------------------------
await page.setViewportSize({ width: 1280, height: 900 })
await page.goto(BASE + "/admin/login", { waitUntil: "networkidle" })
await page.fill('input[type="email"], input[name="email"]', "support@otakunaija.name.ng")
await page.fill('input[type="password"], input[name="password"]', "local-admin-pass")
await page.click('button[type="submit"]')
await page.waitForTimeout(2500)

await page.goto(BASE + "/admin/studio/handbook", { waitUntil: "networkidle" })
const listBody = await page.locator("body").innerText()
check("admin handbook list renders", /handbook/i.test(listBody))
const editLinks = await page.locator('a[href^="/admin/studio/handbook/"]').count()
check("admin list links to each page", editLinks >= 10, `${editLinks} links`)

await page.goto(BASE + "/admin/studio/handbook/start-the-article", { waitUntil: "networkidle" })
await page.waitForTimeout(1200)
check("admin editor has a title field", (await page.locator('input[name="title"], input').count()) > 0)
check("admin editor has the studio editor", (await page.locator('[contenteditable="true"]').count()) > 0)
check("admin editor has a publish control", /publish|save/i.test(await page.locator("body").innerText()))

await page.goto(BASE + "/admin/studio/handbook/feedback", { waitUntil: "networkidle" })
check("feedback admin page renders", /feedback|helpful/i.test(await page.locator("body").innerText()))

await page.goto(BASE + "/admin/broadcasts", { waitUntil: "networkidle" })
const bc = await page.locator("body").innerText()
check("broadcasts page offers email delivery", /Dashboard \+ email/i.test(bc))
const deliverySelect = await page.locator("#broadcast-delivery").count()
check("delivery select exists", deliverySelect === 1)

// --- contributor side: help + onboarding + comments ------------------------
await ctx.clearCookies()
await page.goto(BASE + "/contributors/join", { waitUntil: "networkidle" })
check("contributor join page loads", (await page.locator("h1").count()) === 1)

console.log(fail.length === 0 ? "ALL PART 1 CHECKS PASSED" : `FAILURES: ${fail.join(", ")}`)
await browser.close()
process.exit(fail.length === 0 ? 0 : 1)
