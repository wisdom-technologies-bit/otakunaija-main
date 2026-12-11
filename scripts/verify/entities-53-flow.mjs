import { chromium } from "playwright"
import { execSync } from "node:child_process"

/**
 * Drives the entity flow end to end as an admin against a running build:
 * create by hand, see it in the list, open its public page, and check the
 * infobox and JSON-LD are there.
 */
const BASE = process.env.STUDIO_TEST_BASE_URL ?? "http://127.0.0.1:3210"
const token = execSync("bash -lc 'set -a; . ./.env.local; set +a; node scripts/verify/mint-session.mjs support@otakunaija.name.ng'", { cwd: process.cwd() }).toString()
const name = `Browser Check ${Date.now().toString(36)}`

const browser = await chromium.launch()
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await context.addCookies([{ name: "otakunaija_session", value: token, domain: "127.0.0.1", path: "/" }])
const page = await context.newPage()
const steps = []

await page.goto(`${BASE}/admin/entities/new`, { waitUntil: "domcontentloaded" })
await page.getByLabel("Name", { exact: true }).fill(name)
await page.getByLabel("Summary (max 300 characters, written by a human)").fill("Created in a browser by the verification run.")
await page.getByLabel("Alt text (required with an image)").fill("")
await page.getByLabel("Image URL").fill("")
await page.getByLabel("Genres").fill("Action, Drama")
await page.getByRole("button", { name: "Create entity" }).click()
await page.waitForSelector("text=Created.", { timeout: 15000 })
steps.push({ step: "create", ok: true })
await page.screenshot({ path: "/tmp/shots53/flow-created.png" })

await page.goto(`${BASE}/admin/entities?q=${encodeURIComponent(name)}`, { waitUntil: "domcontentloaded" })
const inList = await page.locator(`text=${name}`).first().isVisible()
steps.push({ step: "appears in admin list", ok: inList })
await page.screenshot({ path: "/tmp/shots53/flow-list.png" })

const href = await page.locator('a[href^="/topics/"]').first().getAttribute("href")
await page.goto(BASE + href, { waitUntil: "domcontentloaded" })
const heading = await page.locator("h1").first().innerText()
const hasInfobox = await page.locator("aside dl dt").first().isVisible()
const ld = await page.evaluate(() =>
  Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((node) => node.textContent ?? "").join("\n"),
)
steps.push({ step: "public page", ok: heading.includes(name), href })
steps.push({ step: "infobox rendered", ok: hasInfobox })
steps.push({ step: "json-ld type", ok: /TVSeries/.test(ld) })
await page.screenshot({ path: "/tmp/shots53/flow-public.png", fullPage: true })

await page.goto(`${BASE}/topics?q=${encodeURIComponent(name)}`, { waitUntil: "domcontentloaded" })
steps.push({ step: "topics search", ok: await page.locator(`text=${name}`).first().isVisible() })
await page.screenshot({ path: "/tmp/shots53/flow-topics.png" })

console.log(JSON.stringify({ name, steps }, null, 1))
await browser.close()
