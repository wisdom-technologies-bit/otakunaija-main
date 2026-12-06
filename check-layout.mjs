import { chromium } from 'playwright'
const TOKEN = process.env.TOKEN
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 360, height: 740 } })
await ctx.addCookies([{ name:'otakunaija_contributor', value:TOKEN, domain:'127.0.0.1', path:'/' }])
await ctx.route('**/*', r => r.request().url().startsWith('http://127.0.0.1:3000') ? r.continue() : r.abort())
const page = await ctx.newPage()
for (const route of ['/contributor','/contributor/articles','/contributor/analytics','/contributor/notifications','/contributor/profile','/contributor/help']) {
  await page.goto('http://127.0.0.1:3000'+route, { waitUntil:'domcontentloaded' })
  await page.waitForTimeout(400)
  const info = await page.evaluate(() => {
    const de = document.documentElement
    const overflow = de.scrollWidth - de.clientWidth
    const small = [...document.querySelectorAll('a,button')].filter(el => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && (r.height < 40 || r.width < 24)
    }).map(el => (el.textContent||'').trim().slice(0,20)+' '+Math.round(el.getBoundingClientRect().height))
    return { overflow, small: small.slice(0,6), h1: document.querySelectorAll('h1').length }
  })
  console.log(route, JSON.stringify(info))
}
await browser.close()
