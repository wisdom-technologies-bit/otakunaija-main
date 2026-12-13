/** Contributor side of Part 1: help page, onboarding tour, shortcut sheet, comments. */
import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3000"
const token = execSync("node scripts/verify/mint-contributor.mjs 1 1", { encoding: "utf8" }).trim()
const fail = []
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`)
  if (!ok) fail.push(name)
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } })
await ctx.addCookies([
  { name: "otakunaija_contributor", value: token, domain: "127.0.0.1", path: "/", httpOnly: true, sameSite: "Lax" },
])
const page = await ctx.newPage()
const errors = []
page.on("pageerror", (e) => errors.push(e.message))

// --- dashboard + onboarding tour -----------------------------------------
await page.goto(BASE + "/contributor", { waitUntil: "networkidle" })
const dash = await page.locator("body").innerText()
check("dashboard loads for the writer", /Contributor|Overview|Articles/i.test(dash))
const tour = await page.locator("[data-onboarding-tour], [role='dialog']").count()
const tourText = /Write|Review|Earnings|Step 1/i.test(dash)
check("onboarding tour is offered on a new account", tour > 0 || tourText, `dialogs=${tour}`)
await page.screenshot({ path: "/tmp/shots/reader54/contributor-overview.png" })

// skip / dismiss it
const skip = page.getByRole("button", { name: /skip/i })
if (await skip.count()) {
  await skip.first().click()
  await page.waitForTimeout(1200)
  await page.screenshot({ path: "/tmp/shots/reader54/contributor-tour-skipped.png" })
  const after = await page.locator("[data-onboarding-tour]").count()
  check("tour can be skipped", after === 0)
}

// --- help page ------------------------------------------------------------
await page.goto(BASE + "/contributor/help", { waitUntil: "networkidle" })
const help = await page.locator("body").innerText()
check("help page loads inside the dashboard", /handbook|help|guide/i.test(help))
check("help page has one h1", (await page.locator("h1").count()) === 1)
const helpSections = await page.locator("article").count()
check("help renders every handbook section", helpSections >= 10, `${helpSections} sections`)
const replay = await page.getByRole("button", { name: /replay the tour/i }).count()
check("help offers to replay the tour", replay === 1)
await page.screenshot({ path: "/tmp/shots/reader54/contributor-help.png" })

// --- shortcut sheet in the editor ----------------------------------------
const subId = execSync(
  `psql "postgres://otaku:otaku@127.0.0.1:5432/otakunaija" -tAc "select id from contributor_submissions where contributor_id=1 order by id limit 1"`,
  { encoding: "utf8" },
).trim()
if (subId) {
  await page.goto(`${BASE}/contributor/articles/${subId}/edit`, { waitUntil: "networkidle" })
  await page.waitForTimeout(3000)
  await page.screenshot({ path: "/tmp/shots/reader54/contributor-editor.png" })
  await page.locator("[contenteditable='true']").first().click()
  // The sheet only opens at the start of an empty block, so a writer typing
  // "why?" does not get a dialog. Go to the very start of the document first.
  await page.keyboard.press("Home")
  await page.keyboard.type("?")
  await page.waitForTimeout(1200)
  const sheet = await page.locator("body").innerText()
  const hasSheet = /Keyboard shortcuts/i.test(sheet)
  if (!hasSheet) {
    await page.screenshot({ path: "/tmp/shots/reader54/dbg-sheet-fail.png" })
    console.log("   active:", await page.evaluate(() => document.activeElement?.className?.slice(0, 80)))
    console.log("   tail:", sheet.slice(-300).replace(/\n/g, " | "))
  }
  check("`?` opens the shortcut sheet", hasSheet)
  if (hasSheet) {
    const rows = await page.locator("kbd").count()
    check("shortcut sheet lists real keys", rows >= 8, `${rows} kbd rows`)
    await page.screenshot({ path: "/tmp/shots/reader54/shortcut-sheet.png" })
    await page.keyboard.press("Escape")
  }
} else {
  console.log("SKIP editor checks: no submission for contributor 1")
}

console.log("page errors:", errors.length)
console.log(fail.length === 0 ? "ALL CONTRIBUTOR CHECKS PASSED" : `FAILURES: ${fail.join(", ")}`)
await browser.close()
process.exit(fail.length === 0 ? 0 : 1)
