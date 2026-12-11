import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { createServer, type Server } from "node:http"
import { fetchRemoteImage, parseImportUrl } from "@/lib/studio/import-image"
import { privateFetchAllowed } from "@/lib/net/safe-fetch"

/**
 * Prompt 53, 1.5. The image importer, driven end to end against a real local
 * HTTP server: a JPEG, a PNG behind a .jpg URL, an oversized file, an HTML page
 * and a redirect to a private address.
 *
 * The fixture host is `fixture.test`, resolved by an INJECTED resolver to
 * 127.0.0.1, and let through by `allowPrivateHosts`. That flag is dead in
 * production: the last test here asserts that `privateFetchAllowed()` is false
 * when NODE_ENV is "production", which is what makes the escape hatch safe.
 */

const JPEG = Buffer.concat([
  Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]),
  Buffer.alloc(64, 0x20),
  Buffer.from([0xff, 0xd9]),
])

const PNG = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  Buffer.alloc(64, 0x00),
])

let server: Server
let port = 0

const resolver = async (hostname: string) => {
  if (hostname === "fixture.test") return [{ address: "127.0.0.1", family: 4 }]
  throw new Error(`unexpected host ${hostname}`)
}

beforeAll(async () => {
  server = createServer((req, res) => {
    const url = req.url ?? "/"
    if (url === "/ok.jpg") {
      res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(JPEG.length) })
      res.end(JPEG)
      return
    }
    if (url === "/actually-a-png.jpg") {
      // A PNG at a .jpg address, with a lying content type.
      res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(PNG.length) })
      res.end(PNG)
      return
    }
    if (url === "/huge.jpg") {
      // Declares a size over the 8 MB ceiling.
      res.writeHead(200, { "content-type": "image/jpeg", "content-length": String(9 * 1024 * 1024) })
      res.end(JPEG)
      return
    }
    if (url === "/page.html") {
      const body = Buffer.from("<!doctype html><html><body>not an image</body></html>")
      res.writeHead(200, { "content-type": "text/html", "content-length": String(body.length) })
      res.end(body)
      return
    }
    if (url === "/to-private") {
      res.writeHead(302, { location: "http://169.254.169.254/latest/meta-data/" })
      res.end()
      return
    }
    res.writeHead(404)
    res.end()
  })
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve))
  const address = server.address()
  if (typeof address === "object" && address) port = address.port
})

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()))
})

const base = () => `http://fixture.test:${port}`

describe("the image importer, end to end against a fixture server", () => {
  it("imports a JPEG", async () => {
    const url = parseImportUrl(`${base()}/ok.jpg`)
    expect(url).not.toBeNull()
    const result = await fetchRemoteImage(url!, { resolver, allowPrivateHosts: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.contentType).toBe("image/jpeg")
    expect(result.ext).toBe("jpg")
  })

  it("accepts a PNG served at a .jpg address, and says it is a PNG", async () => {
    const url = parseImportUrl(`${base()}/actually-a-png.jpg`)
    const result = await fetchRemoteImage(url!, { resolver, allowPrivateHosts: true })
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.contentType).toBe("image/png")
    expect(result.ext).toBe("png")
  })

  it("refuses an oversized file before downloading it", async () => {
    const url = parseImportUrl(`${base()}/huge.jpg`)
    const result = await fetchRemoteImage(url!, { resolver, allowPrivateHosts: true })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.status).toBe(413)
  })

  it("refuses an HTML page", async () => {
    const url = parseImportUrl(`${base()}/page.html`)
    const result = await fetchRemoteImage(url!, { resolver, allowPrivateHosts: true })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.status).toBe(415)
  })

  it("refuses a redirect to a link-local address, even with the test hatch open", async () => {
    const url = parseImportUrl(`${base()}/to-private`)
    const result = await fetchRemoteImage(url!, { resolver, allowPrivateHosts: true })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.status).toBe(400)
    expect(result.error).toMatch(/not allowed/i)
  })

  it("refuses the fixture host when the hatch is closed", async () => {
    const url = parseImportUrl(`${base()}/ok.jpg`)
    const result = await fetchRemoteImage(url!, { resolver })
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.status).toBe(400)
  })
})

describe("the test-only escape hatch is impossible in production", () => {
  it("is live outside production", () => {
    expect(privateFetchAllowed()).toBe(true)
  })

  it("is dead when NODE_ENV is production", () => {
    const previous = process.env.NODE_ENV
    try {
      // @ts-expect-error NODE_ENV is read-only in the Node types.
      process.env.NODE_ENV = "production"
      expect(privateFetchAllowed()).toBe(false)
    } finally {
      // @ts-expect-error restore
      process.env.NODE_ENV = previous
    }
  })
})
