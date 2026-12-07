import { chromium } from 'playwright'
const TOKEN = process.env.TOKEN
const routes = [['/contributor','overview'],['/contributor/articles','articles'],['/contributor/analytics','analytics'],['/contributor/notifications','notifications'],['/contributor/profile','profile'],['/contributor/help','help']]
const sizes = [[360,740,'mobile'],[768,1024,'tablet'],[1280,800,'desktop']]
const browser = await chromium.launch()
const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 } })
await ctx.addCookies([{ name:'otakunaija_contributor', value:TOKEN, domain:'127.0.0.1', path:'/' }])
await ctx.route('**/*', (route) => {
  const url = route.request().url()
  if (url.startsWith('http://127.0.0.1:3000')) return route.continue()
  return route.abort()
})
const page = await ctx.newPage()
for (const [route,name] of routes) {
  for (const [w,h,label] of sizes) {
    await page.setViewportSize({ width:w, height:h })
    await page.goto('http://127.0.0.1:3000'+route, { waitUntil:'domcontentloaded' })
    await page.waitForTimeout(700)
    await page.screenshot({ path:`/tmp/shots/${name}-${label}.png`, fullPage: label!=='mobile' })
  }
}
await browser.close()
console.log('done')
