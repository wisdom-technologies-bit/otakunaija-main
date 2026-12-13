/**
 * Parts 3 and 4 of prompt 54, driven in a real browser against local Postgres.
 */
import { chromium } from "playwright"
import { execSync } from "node:child_process"

const BASE = "http://127.0.0.1:3000"
const fail = []
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? ` — ${detail}` : ""}`)
  if (!ok) fail.push(name)
}
const db = (sqlText) =>
  execSync(`psql "postgres://otaku:otaku@127.0.0.1:5432/otakunaija" -tAc ${JSON.stringify(sqlText)}`, {
    encoding: "utf8",
  }).trim()

const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const article = await browser.newContext({ viewport: { width: 1280, height: 900 } })
const page = await article.newPage()
const errors = []
page.on("pageerror", (e) => errors.push(e.message))

const postId = db("select id from posts where slug='reader54-json-check'")
await page.goto(`${BASE}/blog/reader54-json-check`, { waitUntil: "networkidle" })
const updatesBlock = page.locator("#updates")
check("the article shows an updates log", (await updatesBlock.count()) === 1)
check("both entries are listed", (await updatesBlock.locator("li").count()) === 2)
const text = await updatesBlock.innerText()
check("a correction is labelled as one", /correction/i.test(text))
check("an update is labelled as an update", /update/i.test(text))
check("the article says it was updated", /updated/i.test(await page.locator("article").first().innerText()))

await page.getByRole("button", { name: /report an error/i }).click()
await page.locator("#error-report").fill("The second paragraph repeats the first.")
await page.getByRole("button", { name: /send report/i }).click()
await page.waitForTimeout(1800)
check("the report is acknowledged", /thank you/i.test(await page.locator("article").first().innerText()))
const reported = db("select count(*) from article_error_reports where post_slug='reader54-json-check'")
check("the report reached the database", Number(reported) >= 1, `${reported} rows`)
await page.screenshot({ path: "/tmp/shots/reader54/article-updates.png" })

const leakSlug = `reader54-leak-${Date.now()}`
db(`insert into posts (slug,title,excerpt,content,category,author,tags,featured,trending,views,read_time,published_at,created_at) values ('${leakSlug}','Scheduled piece','An excerpt that is long enough.','Body','News','Desk',ARRAY['Test'],false,false,0,3, now() + interval '2 days', now())`)
const p2 = await article.newPage()
const leakResponse = await p2.goto(`${BASE}/blog/${leakSlug}`, { waitUntil: "domcontentloaded" })
check("a future-dated article is not readable", leakResponse.status() === 404, `status ${leakResponse.status()}`)
const blogHtml = await (await p2.goto(`${BASE}/blog`, { waitUntil: "domcontentloaded" })).text()
check("the blog index does not link a scheduled article", !blogHtml.includes(leakSlug))
const sitemap = await (await p2.goto(`${BASE}/sitemap.xml`, { waitUntil: "domcontentloaded" })).text()
check("the sitemap does not list it", !sitemap.includes(leakSlug))

const archivedSlug = `reader54-arch-${Date.now()}`
db(`insert into posts (slug,title,excerpt,content,category,author,tags,featured,trending,views,read_time,published_at,created_at,archived_at) values ('${archivedSlug}','Archived piece','An excerpt that is long enough.','Body','News','Desk',ARRAY['Test'],false,false,0,3, now() - interval '1 day', now(), now())`)
const archResponse = await p2.goto(`${BASE}/blog/${archivedSlug}`, { waitUntil: "domcontentloaded" })
check("an archived article is not readable", archResponse.status() === 404, `status ${archResponse.status()}`)
await p2.close()

const admin = await browser.newContext({ viewport: { width: 1400, height: 950 } })
const adminPage = await admin.newPage()
await adminPage.goto(`${BASE}/admin/login`, { waitUntil: "networkidle" })
// Credentials come from the environment, never from this file.
await adminPage.fill('input[name="email"]', process.env.ADMIN_EMAIL || "support@otakunaija.name.ng")
await adminPage.fill('input[name="password"]', process.env.ADMIN_PASSWORD || "")
await adminPage.click('button[type="submit"]')
await adminPage.waitForTimeout(3000)
check("signed in to the admin area", adminPage.url().includes("/admin"), adminPage.url())

// Add a correction through the real admin form, which is the path that sets
// posts.last_modified_at. Then the article must say it was updated.
await adminPage.goto(`${BASE}/admin/updates`, { waitUntil: "networkidle" })
await adminPage.selectOption("select >> nth=0", { label: /Why Sports Anime Deserve More Respect/ })
await adminPage.selectOption("select >> nth=1", "correction")
await adminPage.fill("textarea", "An earlier version named the wrong studio.")
await adminPage.getByRole("button", { name: /add (this )?correction|add update|save/i }).first().click()
await adminPage.waitForTimeout(2500)
check("the correction was recorded", /wrong studio/i.test(await adminPage.locator("body").innerText()))
check("the post is marked as modified", db("select last_modified_at is not null from posts where slug='reader54-json-check'") === "t")

await page.goto(`${BASE}/blog/reader54-json-check`, { waitUntil: "networkidle" })
check("the article says it was updated", /updated/i.test(await page.locator("article").first().innerText()))
check("the correction is in the log", /wrong studio/i.test(await page.locator("#updates").innerText()))

const subId = db("select id from contributor_submissions order by id limit 1")
const review = await adminPage.goto(`${BASE}/admin/submissions/${subId}`, { waitUntil: "networkidle" })
const reviewBody = await adminPage.locator("body").innerText()
check("the review screen shows the workflow panel", review.status() === 200 && /workflow/i.test(reviewBody), `status ${review.status()}`)
const status = db(`select status from contributor_submissions where id=${subId}`)
const expected = { draft: "mark submitted", submitted: "mark approved", approved: "mark scheduled" }[status] || "mark "
check("it offers the move the graph allows for a " + status, reviewBody.toLowerCase().includes(expected), expected)
await adminPage.screenshot({ path: "/tmp/shots/reader54/admin-workflow.png" })

const errPage = await adminPage.goto(`${BASE}/admin/error-reports`, { waitUntil: "networkidle" })
check("the error inbox loads", errPage.status() === 200, `status ${errPage.status()}`)
check("the report is in the inbox", /second paragraph repeats/i.test(await adminPage.locator("body").innerText()))
await adminPage.screenshot({ path: "/tmp/shots/reader54/admin-error-reports.png" })

const upPage = await adminPage.goto(`${BASE}/admin/updates`, { waitUntil: "networkidle" })
check("the updates screen loads", upPage.status() === 200, `status ${upPage.status()}`)
check("it lists the correction", /wrong studio/i.test(await adminPage.locator("body").innerText()))
await adminPage.screenshot({ path: "/tmp/shots/reader54/admin-updates.png" })

check("no page errors", errors.length === 0, errors.slice(0, 2).join(" | "))

for (const slug of [leakSlug, archivedSlug]) db(`delete from posts where slug='${slug}'`)
db("delete from article_error_reports where post_slug='reader54-json-check'")
db(`delete from post_updates where post_id=${postId}`)

await browser.close()
console.log(fail.length === 0 ? "ALL PART 3/4 CHECKS PASSED" : `FAILURES: ${fail.join(", ")}`)
