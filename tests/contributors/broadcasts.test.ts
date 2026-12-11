import { describe, expect, it } from "vitest"
import { readFileSync } from "node:fs"
import { allBroadcasts, archiveBroadcast, createBroadcast, liveBroadcasts } from "@/lib/contributors/broadcasts"

/**
 * Editor broadcasts.
 *
 * The behaviour worth holding: a note reaches writers while it is live, drops out
 * when it expires, and archiving hides it without losing the record. The admin
 * action is the only writer, so the table is exercised directly here.
 */
const tag = Date.now().toString(36)

describe("broadcasts", () => {
  it("creates a note and shows it to writers", async () => {
    const created = await createBroadcast({
      title: `Submission window ${tag}`,
      bodyMd: "Closes Friday at noon.",
      level: "notice",
      createdBy: "editor@otakunaija.name.ng",
      expiresAt: null,
    })
    expect(created.ok).toBe(true)

    const live = await liveBroadcasts(5)
    expect(live.some((row) => row.title === `Submission window ${tag}`)).toBe(true)
  })

  it("refuses an empty title", async () => {
    const outcome = await createBroadcast({
      title: "   ",
      bodyMd: "x",
      level: "info",
      createdBy: "editor@otakunaija.name.ng",
      expiresAt: null,
    })
    expect(outcome.ok).toBe(false)
  })

  it("refuses a note that is too long", async () => {
    const outcome = await createBroadcast({
      title: `Long ${tag}`,
      bodyMd: "x".repeat(4001),
      level: "info",
      createdBy: "editor@otakunaija.name.ng",
      expiresAt: null,
    })
    expect(outcome.ok).toBe(false)
  })

  it("keeps an expired note out of the writer's banner", async () => {
    const created = await createBroadcast({
      title: `Expired ${tag}`,
      bodyMd: "This one is already over.",
      level: "info",
      createdBy: "editor@otakunaija.name.ng",
      expiresAt: new Date(Date.now() - 60_000),
    })
    expect(created.ok).toBe(true)
    const live = await liveBroadcasts(10)
    expect(live.some((row) => row.title === `Expired ${tag}`)).toBe(false)
    // ...but it is still in the history, which is the point of archiving rather
    // than deleting.
    const history = await allBroadcasts(50)
    expect(history.some((row) => row.title === `Expired ${tag}`)).toBe(true)
  })

  it("archives a note without deleting it", async () => {
    const created = await createBroadcast({
      title: `Archived ${tag}`,
      bodyMd: "Done with this one.",
      level: "info",
      createdBy: "editor@otakunaija.name.ng",
      expiresAt: null,
    })
    if (!created.ok) throw new Error("not created")

    expect(await archiveBroadcast(created.id)).toBe(true)
    const live = await liveBroadcasts(10)
    expect(live.some((row) => row.id === created.id)).toBe(false)
    const history = await allBroadcasts(50)
    expect(history.find((row) => row.id === created.id)?.archivedAt).toBeInstanceOf(Date)
    // Archiving twice is a no-op, not an error.
    expect(await archiveBroadcast(created.id)).toBe(false)
  })
})

describe("the admin surface", () => {
  it("guards both actions with the admin session", () => {
    const source = readFileSync("app/actions/broadcasts.ts", "utf8")
    expect(source).toContain("requireAdminSession")
    expect(source.match(/await requireAdminSession\(\)/g)?.length).toBe(2)
  })

  it("is internal: the banner is only rendered in the studio", () => {
    const studio = readFileSync("app/(studio)/contributor/(dashboard)/page.tsx", "utf8")
    expect(studio).toContain("BroadcastBanner")
    const readerPages = [
      "app/(site)/blog/[slug]/page.tsx",
      "app/(site)/page.tsx",
      "app/(site)/contributors/page.tsx",
    ]
    for (const file of readerPages) {
      expect(readFileSync(file, "utf8")).not.toContain("BroadcastBanner")
    }
  })
})
