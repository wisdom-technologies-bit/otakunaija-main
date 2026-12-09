import { describe, expect, it } from "vitest"
import { createContributorSessionToken } from "@/lib/contributors/auth"
import { sql } from "@/lib/db"

/**
 * Integration checks against a running build.
 *
 * Run with:
 *   STUDIO_TEST_BASE_URL=http://127.0.0.1:3000 DATABASE_URL=... npx vitest run tests/studio
 *
 * They are skipped (not silently passed) when BASE_URL is absent, so a plain
 * `pnpm test` on a machine without the app running stays green and says so.
 */
// NB: not BASE_URL — Vite reserves that name and overwrites it with "/".
const BASE = process.env.STUDIO_TEST_BASE_URL
const STUDIO_ROUTES = [
  "/contributor",
  "/contributor/articles",
  "/contributor/analytics",
  "/contributor/notifications",
  "/contributor/profile",
  "/contributor/help",
]

const FORBIDDEN_MARKERS = [
  'data-testid="site-header"',
  'data-testid="site-footer"',
  "data-ad-slot",
  "data-global-chrome",
]

async function fetchHtml(path: string, cookie?: string) {
  const res = await fetch(`${BASE}${path}`, {
    headers: cookie ? { cookie } : {},
    redirect: "manual",
  })
  const body = res.status === 200 ? await res.text() : ""
  return { status: res.status, body, location: res.headers.get("location") }
}

async function contributorCookie(contributorId = 1, sessionVersion = 1) {
  const token = await createContributorSessionToken(contributorId, sessionVersion)
  if (!token.ok) throw new Error("could not sign a test contributor session")
  return `otakunaija_contributor=${token.token}`
}

describe.skipIf(!BASE)("studio routes render as an app, not as the website", () => {
  it("anonymous visitors are redirected to the sign-in page", async () => {
    for (const route of STUDIO_ROUTES) {
      const res = await fetchHtml(route)
      expect(res.status, route).toBeGreaterThanOrEqual(300)
      expect(res.status, route).toBeLessThan(400)
      expect(res.location ?? "", route).toContain("/contributors/join")
    }
  })

  it("an admin session cookie is not accepted as a contributor", async () => {
    // The admin cookie is a different name and a different payload; even if a
    // contributor cookie carried the admin email it would fail the signature.
    const res = await fetchHtml("/contributor", "otakunaija_session=forged.admin.token")
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
  })

  it("a suspended contributor is blocked on the next request", async () => {
    // Looked up rather than hard-coded: ids depend on how the dev database was
    // seeded. scripts/dev-db/seed.sql creates one suspended row.
    const rows = (await sql`SELECT id FROM contributors WHERE status = 'suspended' LIMIT 1`) as {
      id: number
    }[]
    if (rows.length === 0) return
    const cookie = await contributorCookie(rows[0].id, 1)
    const res = await fetchHtml("/contributor", cookie)
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
  })

  it("a contributor id that no longer exists is blocked", async () => {
    const cookie = await contributorCookie(9_999_999, 1)
    const res = await fetchHtml("/contributor", cookie)
    expect(res.status).toBeGreaterThanOrEqual(300)
    expect(res.status).toBeLessThan(400)
  })

  it("a signed-in contributor gets the app shell with no public chrome", async () => {
    const cookie = await contributorCookie()
    for (const route of STUDIO_ROUTES) {
      const res = await fetchHtml(route, cookie)
      expect(res.status, `${route} status`).toBe(200)
      for (const marker of FORBIDDEN_MARKERS) {
        expect(res.body.includes(marker), `${route} must not contain ${marker}`).toBe(false)
      }
      expect(res.body).toContain('id="studio-main"')
      expect(res.body).toContain("Skip to content")
    }
  })

  it("every studio page has exactly one h1 and a main landmark", async () => {
    const cookie = await contributorCookie()
    for (const route of STUDIO_ROUTES) {
      const { body } = await fetchHtml(route, cookie)
      const h1s = body.match(/<h1[\s>]/g) ?? []
      expect(h1s.length, `${route} h1 count`).toBe(1)
      expect(body).toContain("<main")
    }
  })
})

/**
 * Prompt 52, 1.3: the editor routes must live inside the dashboard shell.
 * Checked in source so it fails even when no server is running.
 */
describe("the editor is inside the dashboard shell", () => {
  it("the editor layout renders StudioShell in editor mode", async () => {
    const { readFileSync } = await import("node:fs")
    const source = readFileSync("app/(studio)/contributor/(editor)/layout.tsx", "utf8")
    expect(source).toContain("StudioShell")
    expect(source).toContain("editorMode")
    // The old bare full-screen frame is gone.
    expect(source).not.toMatch(/return <div className="min-h-dvh">\{children\}<\/div>/)
  })

  it("the shell hides the mobile tab bar when the keyboard is open", async () => {
    const { readFileSync } = await import("node:fs")
    const source = readFileSync("components/studio/studio-shell.tsx", "utf8")
    expect(source).toContain("visualViewport")
    expect(source).toMatch(/keyboardOpen/)
    expect(source).toContain("STUDIO_EDITOR_FOCUS_STORAGE_KEY")
  })
})

describe.skipIf(!BASE)("editor routes keep the shell", () => {
  it("new and edit both render inside the studio shell", async () => {
    const cookie = await contributorCookie()
    for (const route of ["/contributor/new", "/contributor/articles/1/edit"]) {
      const res = await fetchHtml(route, cookie)
      expect(res.status, route).toBe(200)
      expect(res.body, route).toContain('id="studio-main"')
      expect(res.body, route).toContain('aria-label="Studio tabs"')
      for (const marker of FORBIDDEN_MARKERS) {
        expect(res.body.includes(marker), `${route} must not contain ${marker}`).toBe(false)
      }
    }
  })
})
