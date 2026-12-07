#!/usr/bin/env node
/**
 * Route JS budget measurement.
 *
 * Sums the gzip size of every JavaScript file a route's HTML actually loads
 * (script tags + preloads). That is the number a reader on a weak Nigerian
 * mobile connection pays for.
 *
 *   node scripts/dev-db/measure-bundles.mjs <base-url> [route ...]
 *
 * Prints one JSON object per route on stdout.
 */
import { gzipSync } from "node:zlib"

const BASE = process.argv[2] ?? "http://127.0.0.1:3000"
/** Optional session cookie, so protected routes can be measured too. */
const COOKIE = process.env.MEASURE_COOKIE ?? ""
const ROUTES = process.argv.slice(3)
if (ROUTES.length === 0) {
  ROUTES.push(
    "/blog/solo-leveling-season-3-everything-we-know",
    "/blog/best-shonen-anime-for-beginners",
    "/contributor",
    "/admin/posts/new",
  )
}

const cache = new Map()

async function gzipSize(url) {
  if (cache.has(url)) return cache.get(url)
  const response = await fetch(url)
  if (!response.ok) {
    cache.set(url, null)
    return null
  }
  const buffer = Buffer.from(await response.arrayBuffer())
  const size = gzipSync(buffer).byteLength
  cache.set(url, size)
  return size
}

for (const route of ROUTES) {
  const response = await fetch(`${BASE}${route}`, {
    headers: COOKIE ? { cookie: COOKIE } : {},
    redirect: "manual",
  })
  const html = await response.text()
  const urls = new Set()
  for (const match of html.matchAll(/<script[^>]+src="([^"]+\.js[^"]*)"/g)) urls.add(match[1])
  for (const match of html.matchAll(/<link[^>]+href="([^"]+\.js[^"]*)"/g)) urls.add(match[1])

  let total = 0
  let files = 0
  for (const path of urls) {
    const url = path.startsWith("http") ? path : `${BASE}${path}`
    const size = await gzipSize(url)
    if (size == null) continue
    total += size
    files += 1
  }
  console.log(
    JSON.stringify({ route, status: response.status, js_files: files, js_gzip_bytes: total }),
  )
}
