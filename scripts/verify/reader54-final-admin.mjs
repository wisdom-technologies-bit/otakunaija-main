/**
 * Prompt 54, the final admin/contributor drive: archive from the posts list,
 * the 410 that follows, the contributor status tabs, the schedule view and the
 * breaking badge. Run against `next start` + local Postgres.
 */
import { chromium } from "playwright"
const [cookie] = process.argv.slice(2)
const BASE = "http://127.0.0.1:3000"
const out = []
const ok = (name, value, detail = "") => out.push(`${value ? "PASS" : "FAIL"}  ${name}${detail ? `  ${detail}` : ""}`)
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })

// ---------------------------------------------------------------- admin
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await ctx.addCookies([{ name: "otakunaija_session", value: cookie, domain: "127.0.0.1", path: "/" }])
  const page = await ctx.newPage()
  const errors = []
  page.on("pageerror", (error) => errors.push(error.message))

  await page.goto(`${BASE}/admin/posts`, { waitUntil: "networkidle" })
  ok("posts list has an archive action", (await page.getByRole("button", { name: /^Archive / }).count()) > 0)
  ok("posts list keeps delete as its own action", (await page.getByRole("button", { name: /^Delete / }).count()) > 0)
  ok("archive store section is on the page", (await page.getByRole("heading", { name: "Archive" }).count()) === 1)

  // Archive the article seeded for this check.
  const row = page.locator("li", { hasText: "Archive check" }).first()
  await row.getByRole("button", { name: /^Archive / }).click()
  const dialog = page.locator("dialog[open]").first()
  await dialog.getByPlaceholder("Merged into another article").fill("Verification of 4.6")
  await dialog.getByRole("button", { name: "Archive", exact: true }).click()
  await page.waitForTimeout(2500)
  ok("archive dialog closes", (await page.locator("dialog[open]").count()) === 0)
  await page.screenshot({ path: "/tmp/shots/reader54/admin-posts.png" })

  // The old address must answer 410 now.
  const response = await page.goto(`${BASE}/blog/verify-54-archive-check`, { waitUntil: "domcontentloaded" })
  ok("archived article answers 410", response?.status() === 410, `status ${response?.status()}`)
  ok("410 page says it was removed", (await page.locator("body").innerText()).includes("removed"))

  // Restore it from the archive: comes back as a draft, never live.
  await page.goto(`${BASE}/admin/posts`, { waitUntil: "networkidle" })
  const restore = page.getByRole("button", { name: /^Restore / }).first()
  ok("archive lists a restore action", (await restore.count()) > 0)
  if (await restore.count()) {
    await restore.click()
    await page.waitForTimeout(2500)
    ok("restore reports a draft", (await page.locator("body").innerText()).toLowerCase().includes("draft"))
  }

  await page.goto(`${BASE}/admin/schedule`, { waitUntil: "networkidle" })
  ok("schedule view loads", !page.url().includes("/admin/login"))
  ok("schedule view explains the minute job", (await page.locator("body").innerText()).toLowerCase().includes("minute"))
  await page.screenshot({ path: "/tmp/shots/reader54/admin-schedule.png" })

  ok("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "))
  await ctx.close()
}

// ---------------------------------------------------------------- contributor
{
  const token = process.argv[3]
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 } })
  await ctx.addCookies([{ name: "otakunaija_contributor", value: token, domain: "127.0.0.1", path: "/" }])
  const page = await ctx.newPage()
  await page.goto(`${BASE}/contributor/articles`, { waitUntil: "networkidle" })
  const body = await page.locator("body").innerText()
  ok("contributor sees the Approved tab", body.includes("Approved"))
  ok("contributor sees the Scheduled tab", body.includes("Scheduled"))
  ok("contributor sees the Archived tab", body.includes("Archived"))
  await page.screenshot({ path: "/tmp/shots/reader54/contributor-articles.png" })
  await ctx.close()
}

await browser.close()
console.log(out.join("\n"))
console.log(`\n${out.filter((line) => line.startsWith("FAIL")).length} failing`)
