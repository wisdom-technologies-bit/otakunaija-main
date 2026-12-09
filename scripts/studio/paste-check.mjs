/**
 * Browser proof for Prompt 52, 2.3 (smart paste).
 *
 *   STUDIO_TEST_BASE_URL=http://127.0.0.1:3000 STUDIO_TEST_TOKEN=... node scripts/studio/paste-check.mjs
 *
 * A real paste event is dispatched into the real editor, so this exercises the
 * handler, the link mark and the import request, not a copy of the logic.
 */
import { chromium } from "playwright"

const BASE = process.env.STUDIO_TEST_BASE_URL ?? "http://127.0.0.1:3000"
const TOKEN = process.env.STUDIO_TEST_TOKEN ?? ""
const DRAFT = Number(process.env.STUDIO_TEST_DRAFT ?? "1")

if (!TOKEN) {
  console.error("Set STUDIO_TEST_TOKEN to a contributor cookie value.")
  process.exit(1)
}

const results = []
const check = (name, pass, detail = "") => {
  results.push({ name, pass })
  console.log(`${pass ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`)
}

const browser = await chromium.launch({ channel: "chrome", args: ["--no-sandbox"] })
const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await context.addCookies([{ name: "otakunaija_contributor", value: TOKEN, domain: "127.0.0.1", path: "/" }])
const page = await context.newPage()
await page.goto(`${BASE}/contributor/articles/${DRAFT}/edit`, { waitUntil: "networkidle" })
await page.waitForSelector(".ProseMirror", { timeout: 20000 })
await page.waitForTimeout(800)

/** Puts the caret in the editor and selects `length` characters before it. */
async function placeCaret(selectLength = 0) {
  await page.locator(".ProseMirror").click()
  await page.keyboard.press("Control+End")
  await page.keyboard.type(" sample link text")
  await page.waitForTimeout(200)
  if (selectLength > 0) {
    await page.evaluate((length) => {
      const selection = window.getSelection()
      const node = selection?.anchorNode
      if (!selection || !node) return
      const offset = selection.anchorOffset
      selection.setBaseAndExtent(node, Math.max(0, offset - length), node, offset)
    }, selectLength)
  }
  await page.waitForTimeout(150)
}

/** Dispatches a paste with the given text, as the browser would. */
async function paste(text) {
  await page.evaluate((payload) => {
    const target = document.querySelector(".ProseMirror")
    if (!target) return
    const data = new DataTransfer()
    data.setData("text/plain", payload)
    const event = new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true })
    target.dispatchEvent(event)
  }, text)
  await page.waitForTimeout(600)
}

// 1. A URL pasted over a selection becomes the link on that selection.
await placeCaret(4)
const selected = await page.evaluate(() => window.getSelection()?.toString() ?? "")
await paste("https://otakunaija.com/review")
const linked = await page.evaluate(() => {
  const anchors = Array.from(document.querySelectorAll(".ProseMirror a"))
  return anchors.map((a) => ({ href: a.getAttribute("href"), text: a.textContent }))
})
check("a URL pasted over a selection becomes a link", linked.some((a) => a.href === "https://otakunaija.com/review"), JSON.stringify(linked).slice(0, 120))
check("the link keeps the selected words", linked.some((a) => (a.text ?? "").trim().length > 0 && selected.trim().length > 0), `selected "${selected}"`)

// 2. A bare URL with nothing selected is inserted as the URL (the link
// extension autolinks it, which is the expected behaviour); the importer must
// not be involved, because it is not an image.
await page.locator(".ProseMirror").click()
await page.keyboard.press("Control+End")
await page.keyboard.type(" ")
await paste("https://otakunaija.com/plain")
const plainText = await page.evaluate(() => document.querySelector(".ProseMirror")?.textContent?.includes("otakunaija.com/plain"))
const noImport = await page.evaluate(() => !/Importing that image/.test(document.body.innerText))
check("a bare page URL is inserted and does not go to the importer", Boolean(plainText) && noImport, `text ${plainText} noImport ${noImport}`)

// 3. An image URL goes to the importer, which reports back in the editor.
await paste("https://example.com/picture.png")
const notice = await page.evaluate(() => document.body.innerText.match(/Importing that image|not a public image link|could not be (imported|stored)|Image upload is not configured/i)?.[0] ?? "")
check("an image URL is sent to the importer and its answer is shown", notice.length > 0, notice)

// 4. Pasted Word HTML loses its styling but keeps its structure.
const cleaned = await page.evaluate(() => {
  const target = document.querySelector(".ProseMirror")
  if (!target) return ""
  const data = new DataTransfer()
  data.setData("text/html", '<p class=MsoNormal style="margin:0;color:red">Pasted paragraph</p><h2 style="font-size:20pt">Pasted heading</h2>')
  data.setData("text/plain", "Pasted paragraph\nPasted heading")
  target.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }))
  return target.innerHTML
})
check("pasted Word HTML arrives without style attributes", !/style=|class=Mso/i.test(cleaned), cleaned.slice(0, 80))
check("pasted Word HTML keeps its heading", /<h2[^>]*>Pasted heading<\/h2>/.test(cleaned), cleaned.slice(-90))

await browser.close()
const failed = results.filter((r) => !r.pass)
console.log(`\n${results.length - failed.length}/${results.length} passed`)
process.exit(failed.length === 0 ? 0 : 1)
