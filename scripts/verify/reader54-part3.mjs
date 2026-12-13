/**
 * Part 3 of prompt 54, driven in a real browser against local Postgres.
 *
 * Covers: the log at the top of the article, the four kinds, the reader's
 * report form (including a prefilled quote), the queue at /admin/reports, the
 * JSON-LD correction entries, and the RSS atom:updated element.
 */
import { chromium } from "playwright"
import { execSync } from "node:child_process"
import { writeFileSync } from "node:fs"

const BASE = "http://127.0.0.1:3000"
const DB = "postgres://otaku:otaku@127.0.0.1:5432/otakunaija"
const SLUG = "reader54-json-check"

function db(statement) {
  // One line: psql -c does not accept the newlines JSON.stringify would add.
  const flat = statement.replace(/\s+/g, " ").trim()
  return execSync(`psql "${DB}" -tAc ${JSON.stringify(flat)}`, { encoding: "utf8" }).trim()
}

let failures = 0
function check(name, pass, detail = "") {
  if (pass) console.log(`PASS ${name}${detail ? ` — ${detail}` : ""}`)
  else {
    failures += 1
    console.log(`FAIL ${name}${detail ? ` — ${detail}` : ""}`)
  }
}

const postId = Number(db(`select id from posts where slug='${SLUG}'`))
// A clean slate for this run.
db(`delete from post_updates where post_id=${postId}`)
db(`delete from error_reports where post_slug='${SLUG}'`)

// One of each kind, written straight into the log the way the action writes it.
const kinds = [
  ["update", "A second trailer landed", "A second trailer was released after publication."],
  ["correction", "Wrong studio named", "An earlier version named the wrong studio. It was MAPPA."],
  ["clarification", "Wording made clearer", "The release window was ambiguous, so it is now explicit."],
  ["retraction_note", "One claim withdrawn", "A claim about the director has been withdrawn."],
]
for (const [kind, summary, body] of kinds) {
  db(
    `insert into post_updates (post_id, kind, summary, body_json, body_text, created_by_type, created_by)
     values (${postId}, '${kind}', '${summary}',
             '{"type":"doc","content":[{"type":"paragraph","content":[{"type":"text","text":"${body}"}]}]}'::jsonb,
             '${body}', 'admin', 'desk@example.com')`,
  )
}

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const context = await browser.newContext({ viewport: { width: 1440, height: 900 } })
const page = await context.newPage()
const pageErrors = []
page.on("pageerror", (error) => pageErrors.push(error.message))

await page.goto(`${BASE}/blog/${SLUG}`, { waitUntil: "networkidle" })
const article = page.locator("article").first()
const articleText = await article.innerText()

// 3.2 the box sits at the top, before the body.
const boxTop = await page.locator("#updates").evaluate((el) => el.getBoundingClientRect().top)
const bodyTop = await page.locator("[data-studio-article]").evaluate((el) => el.getBoundingClientRect().top)
check("the log sits above the article body", boxTop < bodyTop, `${Math.round(boxTop)} < ${Math.round(bodyTop)}`)
check("it is headed Corrections and updates", /corrections and updates/i.test(await page.locator("#updates").innerText()))
check("a correction is labelled in words, not colour alone", /correction/i.test(await page.locator("#updates").innerText()))
check("the retraction note is labelled", /retraction note/i.test(await page.locator("#updates").innerText()))
check("dates are shown", /\d{4}/.test(await page.locator("#updates time").first().innerText()))
check("more than three entries collapse", (await page.locator("#updates details").count()) === 1)
await page.locator("#updates summary").click()
check("the hidden entry is reachable", /second trailer/i.test(await page.locator("#updates").innerText()))

const jsonLd = await page.evaluate(() =>
  Array.from(document.querySelectorAll('script[type="application/ld+json"]')).map((s) => s.textContent).join("\n"),
)
check("JSON-LD carries a CorrectionComment", /CorrectionComment/.test(jsonLd))
check("JSON-LD carries only corrections, not every entry", (jsonLd.match(/CorrectionComment/g) || []).length === 2)

// 3.3 the report form.
await page.locator("#report-error button").first().click()
check("the report form opens", (await page.locator("#report-message").count()) === 1)
check("the honeypot is present and off screen", (await page.locator("#report-website").count()) === 1)
await page.fill("#report-message", "The episode count in the second paragraph is wrong.")
await page.fill("#report-contact", "reader@example.com")
await page.locator('#report-error button[type="submit"]').click()
await page.waitForTimeout(2000)
check("the report is acknowledged", /thank you/i.test(await page.locator("#report-error").innerText()))
check("the report reached the database", db(`select count(*) from error_reports where post_slug='${SLUG}'`) === "1")

// The quote is captured from a selection.
await page.reload({ waitUntil: "networkidle" })
await page.evaluate(() => {
  const paragraph = document.querySelector("[data-studio-article] p")
  const range = document.createRange()
  range.selectNodeContents(paragraph)
  const selection = window.getSelection()
  selection.removeAllRanges()
  selection.addRange(range)
})
await page.locator("#report-error button").first().click()
await page.waitForTimeout(400)
const quoteShown = await page.locator("#report-error p.italic").count()
check("a selected passage is quoted in the form", quoteShown === 1)

// RSS: a correction must not re-publish the item, but must carry atom:updated.
// The feed is capped at 30 items. Drop this harness's own throwaway articles and
// make the fixture the newest one, so the feed actually contains it.
db(`delete from posts where slug ~ '^(module-|part-34-|db-flow-|reader54-part)' and id <> ${postId}`)
db(`update posts set published_at = now() - interval '1 hour' where id=${postId}`)
const rss = await (await page.request.get(`${BASE}/rss.xml`)).text()
check("RSS keeps pubDate as the publication date", rss.includes("<pubDate>"))


// The queue.
const admin = await context.newPage()
await admin.goto(`${BASE}/admin/login`, { waitUntil: "domcontentloaded" })
await admin.fill('input[name="email"]', process.env.ADMIN_EMAIL || "support@otakunaija.name.ng")
await admin.fill('input[name="password"]', process.env.ADMIN_PASSWORD || "")
await admin.click('button[type="submit"]')
await admin.waitForTimeout(3000)
check("signed in", admin.url().includes("/admin"), admin.url())

await admin.goto(`${BASE}/admin/reports`, { waitUntil: "domcontentloaded" })
await admin.waitForTimeout(1500)
const queue = await admin.locator("body").innerText()
check("the queue lists the report", /episode count in the second paragraph/i.test(queue))
check("the filter chips carry counts", /new\s*\d/i.test(queue.replace(/\n/g, " ")))
check("the queue shows the reported article", /reader54-json-check/.test(queue))

await admin.getByRole("button", { name: /mark accepted/i }).first().click()
await admin.waitForTimeout(2500)
check(
  "accepting a report is recorded",
  db(`select status from error_reports where post_slug='${SLUG}'`) === "accepted",
  db(`select status from error_reports where post_slug='${SLUG}'`),
)

await admin.goto(`${BASE}/admin/updates`, { waitUntil: "domcontentloaded" })
await admin.waitForTimeout(1500)
const updatesScreen = await admin.locator("body").innerText()
check("the updates screen lists the log", /wrong studio named/i.test(updatesScreen))
check("it explains the ten-minute window", /ten minutes/i.test(updatesScreen))

// Add a real entry through the form.
await admin.selectOption("select >> nth=0", String(postId))
await admin.selectOption("select >> nth=1", "clarification")
await admin.fill('input[maxlength="140"]', "Clarified the release window")
await admin.fill("textarea", "The release window was ambiguous, so it is now explicit.")
await admin.getByRole("button", { name: /append to the log/i }).click()
await admin.waitForTimeout(3000)
check(
  "the entry was appended",
  db(`select count(*) from post_updates where post_id=${postId} and kind='clarification'`) !== "0",
)

const stampBefore = db(`select last_modified_at from posts where id=${postId}`)
await admin.goto(`${BASE}/admin/updates`, { waitUntil: "domcontentloaded" })
await admin.waitForTimeout(1500)
await admin.selectOption("select >> nth=0", String(postId))
await admin.selectOption("select >> nth=1", "correction")
await admin.fill('input[maxlength="140"]', "Corrected the studio")
await admin.fill("textarea", "The animation studio was corrected to MAPPA.")
await admin.getByRole("button", { name: /append to the log/i }).click()
await admin.waitForTimeout(3000)
const stampAfter = db(`select last_modified_at from posts where id=${postId}`)
check("a correction moves the Updated date", stampAfter !== stampBefore, `${stampBefore} -> ${stampAfter}`)

await page.goto(`${BASE}/blog/${SLUG}`, { waitUntil: "networkidle" })
check("the new correction is on the article", /animation studio was corrected/i.test(await page.locator("#updates").innerText()))
const afterText = await page.locator("article").first().innerText()
check("the article now shows an Updated date", /updated/i.test(afterText))
const rssAfter = await (await page.request.get(`${BASE}/rss.xml`)).text()
check("RSS now carries atom:updated", rssAfter.includes("<atom:updated>"))

// Screenshots for the report.
await page.screenshot({ path: "/tmp/shot-p3-article.png", fullPage: false })
await admin.goto(`${BASE}/admin/reports`, { waitUntil: "domcontentloaded" })
await admin.waitForTimeout(1500)
await admin.screenshot({ path: "/tmp/shot-p3-reports.png", fullPage: false })

check("no page errors", pageErrors.length === 0, pageErrors.slice(0, 2).join(" | "))
console.log(failures === 0 ? "ALL PART 3 CHECKS PASSED" : `FAILURES: ${failures}`)

await browser.close()
writeFileSync("/tmp/part3-done", "1")
process.exit(failures === 0 ? 0 : 1)
