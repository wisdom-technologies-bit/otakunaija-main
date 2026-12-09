import { describe, it, expect } from "vitest"
import { readFileSync } from "node:fs"
import { resolve } from "node:path"
import { capabilitiesFor } from "@/lib/studio/capabilities"
import { runChecks, type CheckMeta } from "@/lib/studio/checks"

/**
 * Prompt 53, 0B.1/0B.4.
 *
 * Two promises are tested here, because both are easy to break later:
 *
 *  1. Admin and contributor differ ONLY in the documented capability flags.
 *     A new flag that is not listed below fails the test, which forces whoever
 *     adds it to say, in PARITY.md, why the roles differ.
 *  2. The classic editor cannot be reached from the studio UI: no `classic`
 *     href is rendered anywhere in the shared editor.
 */

const DOCUMENTED_ADMIN_ONLY = [
  "createEntitiesDirectly",
  "editEntityFacts",
  "overrideChecks",
  "publish",
  "publishingMeta",
  "reviewSubmissions",
  "editOthersWork",
  "allMedia",
] as const

describe("studio capability matrix", () => {
  it("differs only in the documented admin-only flags", () => {
    const contributor = capabilitiesFor("contributor")
    const admin = capabilitiesFor("admin")
    const differing = (Object.keys(contributor) as (keyof typeof contributor)[]).filter(
      (key) => contributor[key] !== admin[key],
    )
    expect(differing.sort()).toEqual([...DOCUMENTED_ADMIN_ONLY].sort())
  })

  it("gives the admin everything the contributor has", () => {
    const contributor = capabilitiesFor("contributor")
    const admin = capabilitiesFor("admin")
    for (const [key, value] of Object.entries(contributor)) {
      if (!value) continue
      expect(admin[key as keyof typeof admin], `${key} must be true for an admin too`).toBe(true)
    }
  })

  it("keeps publishing and fact editing away from contributors", () => {
    const contributor = capabilitiesFor("contributor")
    expect(contributor.publish).toBe(false)
    expect(contributor.overrideChecks).toBe(false)
    expect(contributor.editEntityFacts).toBe(false)
    expect(contributor.createEntitiesDirectly).toBe(false)
  })
})

describe("the classic editor is not linked from the studio", () => {
  const files = [
    "components/studio/editor/studio-editor.tsx",
    "components/studio/editor/admin-editor.tsx",
    "components/studio/editor/contributor-editor.tsx",
    "components/studio/editor/admin-meta-panel.tsx",
  ]

  it.each(files)("%s has no classic href or label", (file) => {
    const source = readFileSync(resolve(process.cwd(), file), "utf8")
    expect(source).not.toMatch(/classic=1/)
    expect(source).not.toMatch(/Classic editor/)
  })
})

describe("a blocking check blocks a contributor and warns an admin", () => {
  const meta: CheckMeta = {
    title: "Short",
    excerpt: "Too short to pass",
    category: "",
    tags: [],
    coverImage: "",
    sources: [],
    role: "contributor",
  }
  const doc = { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }] }

  it("blocks the contributor", () => {
    const report = runChecks(doc as never, meta)
    expect(report.blocking.length).toBeGreaterThan(0)
    expect(report.canSubmit).toBe(false)
  })

  it("does not block the admin, but still reports the same findings", () => {
    const contributor = runChecks(doc as never, meta)
    const admin = runChecks(doc as never, { ...meta, role: "admin" })
    expect(admin.canSubmit).toBe(true)
    expect(admin.blocking.map((finding) => finding.id)).toEqual(
      contributor.blocking.map((finding) => finding.id),
    )
  })
})
