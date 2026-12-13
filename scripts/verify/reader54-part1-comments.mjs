/** Inline review comments and preview modes, driven in a real browser. */
import { chromium } from "playwright"

const BASE = "http://127.0.0.1:3000"
const fail = []
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`)
  if (!ok) fail.push(name)
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const ctx = await browser.newContext({ viewport: { width: 1280, height: 1000 } })
const page = await ctx.newPage()
const errors = []
page.on("pageerror", (e) => errors.push(e.message))

await page.goto(BASE + "/admin/login", { waitUntil: "networkidle" })
await page.fill('input[type="email"], input[name="email"]', "support@otakunaija.name.ng")
await page.fill('input[type="password"], input[name="password"]', "local-admin-pass")
await page.click('button[type="submit"]')
await page.waitForTimeout(2500)

await page.goto(BASE + "/admin/submissions/1", { waitUntil: "networkidle" })
await page.waitForTimeout(1200)
const bodyText = await page.locator("body").innerText()
check("review screen shows the comments panel", /Comments \(\d+ open\)/.test(bodyText))

// select a phrase inside the rendered document and comment on it
const doc = page.locator("#submission-document")
check("document container exists", (await doc.count()) === 1)
const box = await doc.boundingBox()
await page.mouse.move(box.x + 40, box.y + 30)
await page.mouse.down()
await page.mouse.move(box.x + 320, box.y + 30, { steps: 12 })
await page.mouse.up()
await page.waitForTimeout(600)
const composer = page.locator("textarea").first()
check("selecting text offers a comment box", (await composer.count()) > 0)
if (await composer.count()) {
  await composer.fill("This opening needs a date.")
  await page.getByRole("button", { name: /^Comment$/ }).click()
  await page.waitForTimeout(1800)
  const after = await page.locator("body").innerText()
  check("the comment is saved and listed", after.includes("This opening needs a date."))
  await page.screenshot({ path: "/tmp/shots/reader54/admin-review-comments.png" })

  // resolve it
  const resolve = page.getByRole("button", { name: /Resolve this comment/ }).first()
  if (await resolve.count()) {
    await resolve.click()
    await page.waitForTimeout(1500)
    check("a comment can be resolved", (await page.locator("body").innerText()).includes("resolved"))
  }
}

// preview modes in the studio
await page.goto(BASE + "/admin/studio/new", { waitUntil: "networkidle" }).catch(() => null)
const editorUrl = page.url()
console.log("new article url:", editorUrl)

console.log("page errors:", errors.length)
console.log(fail.length === 0 ? "ALL COMMENT CHECKS PASSED" : `FAILURES: ${fail.join(", ")}`)
await browser.close()
process.exit(fail.length === 0 ? 0 : 1)
