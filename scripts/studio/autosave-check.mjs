/**
 * Browser proof for Prompt 52, 2.2 (autosave, conflicts, cross-tab).
 *
 * Run against a started app and a real Postgres:
 *   STUDIO_TEST_BASE_URL=http://127.0.0.1:3000 STUDIO_TEST_TOKEN=... node scripts/studio/autosave-check.mjs
 *
 * It drives the real editor with real cookies and prints one line per claim, so
 * the report can quote results instead of intentions. Nothing is mocked: the
 * conflict is produced by a second browser context actually saving.
 */
import { chromium } from "playwright"

const BASE = process.env.STUDIO_TEST_BASE_URL ?? "http://127.0.0.1:3000"
const TOKEN = process.env.STUDIO_TEST_TOKEN ?? ""
const DRAFT = Number(process.env.STUDIO_TEST_DRAFT ?? "1")
const COOKIE = "otakunaija_contributor"

if (!TOKEN) {
  console.error("Set STUDIO_TEST_TOKEN to a contributor cookie value.")
  process.exit(1)
}

const results = []
const check = (name, pass, detail = "") => {
  results.push({ name, pass, detail })
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`)
}

const browser = await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] })

/** Types at the end of the document and proves the words landed. */
async function typeAtEnd(page, text) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    await page.locator(".ProseMirror").click()
    await page.keyboard.press("Control+End")
    await page.keyboard.type(text)
    await page.waitForTimeout(300)
    const landed = await page.evaluate((needle) => document.querySelector(".ProseMirror")?.textContent?.includes(needle), text.trim())
    if (landed) return true
  }
  return false
}

/** Reads the snapshot keys, waiting for an asynchronous write to land. */
async function snapshotKeys(page, attempts = 12) {
  for (let i = 0; i < attempts; i += 1) {
    const keys = await page.evaluate(async () => {
      const request = indexedDB.open("otakunaija-studio")
      const db = await new Promise((resolve, reject) => {
        request.onsuccess = () => resolve(request.result)
        request.onerror = () => reject(request.error)
      })
      const store = db.transaction("snapshots", "readonly").objectStore("snapshots")
      const all = await new Promise((resolve) => {
        const req = store.getAllKeys()
        req.onsuccess = () => resolve(req.result)
      })
      db.close()
      return all
    })
    if (keys.length > 0) return keys
    await page.waitForTimeout(500)
  }
  return []
}

async function openEditor(context) {
  const page = await context.newPage()
  await page.goto(`${BASE}/contributor/articles/${DRAFT}/edit`, { waitUntil: "networkidle" })
  await page.waitForSelector(".ProseMirror", { timeout: 20000 })
  return page
}

/**
 * One context, two tabs. BroadcastChannel is per storage partition, so two
 * separate contexts would be two different browsers and could never see each
 * other: the cross-tab lock is only meaningful between tabs of one browser,
 * which is the case this is testing.
 */
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await context.addCookies([{ name: COOKIE, value: TOKEN, domain: "127.0.0.1", path: "/" }])

// ---------------------------------------------------------------------------
// 1. A local snapshot is written within the debounce, before any server save.
// ---------------------------------------------------------------------------
const pageA = await openEditor(context)
await typeAtEnd(pageA, " autosave-probe-1")
await pageA.waitForTimeout(600)

const snapshot = await snapshotKeys(pageA)
check("IndexedDB holds a snapshot keyed per draft and person", snapshot.includes(`contributor:1:${DRAFT}`), String(snapshot))

// ---------------------------------------------------------------------------
// 2. The server save clears the snapshot and the status says saved.
// ---------------------------------------------------------------------------
await pageA.waitForTimeout(6000)
const statusText = await pageA.locator("text=/Saved \\d|Offline: saved on this device/").first().textContent().catch(() => "")
check("autosave reached the server", /Saved/.test(statusText ?? ""), (statusText ?? "").trim())

const afterSave = await snapshotKeys(pageA, 2)
check("a successful save clears the local snapshot", !afterSave.includes(`contributor:1:${DRAFT}`), String(afterSave))

// ---------------------------------------------------------------------------
// 3. A second tab is read-only and can take the draft over.
// ---------------------------------------------------------------------------
const pageB = await openEditor(context)
await pageB.waitForTimeout(1200)
const bannerB = await pageB.locator("text=This draft is open in another tab").count()
check("second tab sees the cross-tab banner", bannerB > 0, `${bannerB} banner(s)`)
const editableB = await pageB.evaluate(() => {
  const el = document.querySelector(".ProseMirror")
  return el?.getAttribute("contenteditable")
})
check("second tab's editor is not editable", editableB === "false", `contenteditable=${editableB}`)

await pageB.getByRole("button", { name: "Open here instead" }).click()
await pageB.waitForTimeout(800)
const editableB2 = await pageB.evaluate(() => document.querySelector(".ProseMirror")?.getAttribute("contenteditable"))
check("'Open here instead' hands the draft to the second tab", editableB2 === "true", `contenteditable=${editableB2}`)
const bannerA = await pageA.locator("text=This draft is open in another tab").count()
check("the first tab stands down", bannerA > 0, `${bannerA} banner(s)`)

// ---------------------------------------------------------------------------
// 4. A stale tab gets the 409 dialog, not a silent overwrite.
// ---------------------------------------------------------------------------
// Tab A held the draft, so force a real conflict: A takes it back, both type,
// and B (which holds an older version) saves last.
await pageA.getByRole("button", { name: "Open here instead" }).click()
await pageA.waitForTimeout(500)

// Write straight to the database through the beacon route with B's stale base,
// then let A save: A must be the one that reports the conflict.
const staleBase = await pageB.evaluate(async (id) => {
  const response = await fetch("/api/studio/draft-beacon", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ id, baseVersion: null, payload: { docJson: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "written by the other device" }] }] }), title: "Other device", excerpt: "x" } }),
  })
  return { status: response.status, body: await response.json() }
}, DRAFT)
check("beacon route saves for a signed-in contributor", staleBase.status === 200, `status ${staleBase.status}`)

await typeAtEnd(pageA, " autosave-probe-2")
await pageA.waitForTimeout(6500)
const conflictDialog = await pageA.locator("text=This draft was saved somewhere else").count()
check("stale save opens the conflict dialog", conflictDialog > 0, `${conflictDialog} dialog(s)`)

if (conflictDialog > 0) {
  await pageA.getByRole("button", { name: "Compare" }).click()
  await pageA.waitForTimeout(400)
  const compareShown = await pageA.locator("text=Red is the server copy only").count()
  check("compare view renders the diff", compareShown > 0)
  await pageA.screenshot({ path: "/tmp/conflict-compare.png" })
  await pageA.getByRole("button", { name: "Keep mine" }).click()
  await pageA.waitForTimeout(6500)
  const savedAfter = await pageA.locator("text=/Saved \\d/").first().textContent().catch(() => "")
  check("'Keep mine' writes through and saves", /Saved/.test(savedAfter ?? ""), (savedAfter ?? "").trim())
}

// ---------------------------------------------------------------------------
// 5. Offline: the banner appears and the words stay on the device.
// ---------------------------------------------------------------------------
await context.setOffline(true)
await pageA.evaluate(() => window.dispatchEvent(new Event("offline")))
const offlineTyped = await typeAtEnd(pageA, " offline-probe")
check("offline typing lands in the editor", offlineTyped)
await pageA.waitForTimeout(6500)
const offlineBanner = await pageA.locator("text=Offline: saved on this device").count()
check("offline shows the on-device banner", offlineBanner > 0, `${offlineBanner} match(es)`)
const offlineSnapshot = await snapshotKeys(pageA)
check("offline work is kept in IndexedDB", offlineSnapshot.includes(`contributor:1:${DRAFT}`), String(offlineSnapshot))
await pageA.screenshot({ path: "/tmp/autosave-offline.png" })

// Back online: the banner clears and the snapshot is cleared by the next save.
await context.setOffline(false)
await pageA.evaluate(() => window.dispatchEvent(new Event("online")))
await pageA.waitForTimeout(6500)
const backOnline = await pageA.locator("text=Offline: saved on this device").count()
check("coming back online clears the offline banner", backOnline === 0, `${backOnline} match(es)`)

// A dialog left open from a recovered conflict would block the next steps.
const leftover = await pageA.getByRole("button", { name: "Decide later" }).count()
if (leftover > 0) await pageA.getByRole("button", { name: "Decide later" }).click()
await pageA.waitForTimeout(400)

// ---------------------------------------------------------------------------
// 6. A killed tab's words are offered back on the next open.
// ---------------------------------------------------------------------------
await context.setOffline(true)
await typeAtEnd(pageA, " killed-tab-probe")
await pageA.waitForTimeout(600)
await pageA.close({ runBeforeUnload: false })
// The writer comes back later, on a network that works again.
await context.setOffline(false)
const reopened = await openEditor(context)
await reopened.waitForTimeout(1200)
const recovered = await reopened.locator("text=Found unsaved words from a previous session").count()
check("a killed tab's snapshot is offered back", recovered > 0, `${recovered} banner(s)`)
await reopened.screenshot({ path: "/tmp/autosave-recovered.png" })

await browser.close()
const failed = results.filter((result) => !result.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length === 0 ? 0 : 1)
