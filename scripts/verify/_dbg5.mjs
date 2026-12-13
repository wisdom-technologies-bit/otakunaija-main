import { chromium } from "playwright"
const b = await chromium.launch({ executablePath: "/usr/bin/google-chrome" })
const c = await b.newContext({ viewport: { width: 1440, height: 900 } })
const p = await c.newPage()
p.on("response", async (r) => { if (r.status() >= 400) console.log(r.status(), r.url()) })
await p.goto("http://127.0.0.1:3000/blog/reader54-json-check", { waitUntil: "networkidle" })
await p.waitForTimeout(1500)
await b.close()
