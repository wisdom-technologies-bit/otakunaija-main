import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { createSessionToken } from "@/lib/auth"

/**
 * Prompt 52, 1.4: the admin post routes must open the studio, not the classic
 * markdown form. The classic form is reachable only with `?classic=1`.
 *
 * The source assertions run everywhere; the HTTP assertions need a running
 * build (STUDIO_TEST_BASE_URL) and are skipped, not silently passed, without it.
 */
const BASE = process.env.STUDIO_TEST_BASE_URL

const NEW_PAGE = "app/(admin)/admin/posts/new/page.tsx"
const EDIT_PAGE = "app/(admin)/admin/posts/[id]/edit/page.tsx"

describe("admin post routes default to the studio (source)", () => {
  it("the new-post page renders the studio unless classic=1", () => {
    const source = readFileSync(NEW_PAGE, "utf8")
    expect(source).toContain("AdminNewPost")
    expect(source).toMatch(/classic === "1"/)
    // The classic editor must sit inside the classic branch, i.e. after it.
    const classicBranch = source.indexOf('classic === "1"')
    const classicEditor = source.indexOf("<PostEditor")
    expect(classicEditor).toBeGreaterThan(classicBranch)
  })

  it("the edit page renders the studio unless classic=1", () => {
    const source = readFileSync(EDIT_PAGE, "utf8")
    expect(source).toContain("<AdminEditor")
    expect(source).toMatch(/classic === "1"/)
    const classicBranch = source.indexOf('classic === "1"')
    const classicEditor = source.indexOf("<PostEditor")
    expect(classicEditor).toBeGreaterThan(classicBranch)
  })

  it("the edit page checks the markdown round trip before converting", () => {
    const source = readFileSync(EDIT_PAGE, "utf8")
    expect(source).toContain("isLosslessMarkdownRoundTrip")
    expect(source).toContain("markdownToDoc")
  })

  it("the old /admin/studio route redirects instead of rendering a second editor", () => {
    const source = readFileSync("app/(admin)/admin/studio/[id]/page.tsx", "utf8")
    expect(source).toContain("redirect(`/admin/posts/${postId}/edit`)")
  })
})

async function adminCookie() {
  const token = await createSessionToken("support@otakunaija.name.ng")
  return `otakunaija_session=${token}`
}

async function fetchHtml(path: string, cookie: string) {
  const res = await fetch(`${BASE}${path}`, { headers: { cookie }, redirect: "manual" })
  return { status: res.status, body: res.status === 200 ? await res.text() : "", location: res.headers.get("location") }
}

describe.skipIf(!BASE)("admin post routes render the studio in the browser payload", () => {
  it("edit opens the studio and not the classic form", async () => {
    const cookie = await adminCookie()
    const res = await fetchHtml("/admin/posts/1/edit", cookie)
    expect(res.status).toBe(200)
    expect(res.body).toContain("Classic editor")
    expect(res.body).not.toContain('name="content"')
  })

  it("?classic=1 opens the markdown form", async () => {
    const cookie = await adminCookie()
    const res = await fetchHtml("/admin/posts/1/edit?classic=1", cookie)
    expect(res.status).toBe(200)
    expect(res.body).toContain('name="content"')
    expect(res.body).not.toContain("Classic editor")
  })

  it("new opens the studio and not the classic form", async () => {
    const cookie = await adminCookie()
    const res = await fetchHtml("/admin/posts/new", cookie)
    expect(res.status).toBe(200)
    expect(res.body).toContain("Classic editor")
    expect(res.body).not.toContain('name="content"')
  })

  it("new?classic=1 opens the markdown form", async () => {
    const cookie = await adminCookie()
    const res = await fetchHtml("/admin/posts/new?classic=1", cookie)
    expect(res.status).toBe(200)
    expect(res.body).toContain('name="content"')
  })

  it("/admin/studio/[id] redirects to the post edit route", async () => {
    const cookie = await adminCookie()
    const res = await fetchHtml("/admin/studio/1", cookie)
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
    expect(res.location).toContain("/admin/posts/1/edit")
  })

  it("anonymous visitors get no studio at all", async () => {
    const res = await fetchHtml("/admin/posts/1/edit", "")
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
  })
})
