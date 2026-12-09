import { afterAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"
import { saveSubmissionDraft, saveSubmissionDraftGuarded, type DraftSaveInput } from "@/lib/contributors/repo"

/**
 * Prompt 52, 2.2: optimistic concurrency.
 *
 * Two tabs on one draft used to mean the later save silently won. The version
 * guard makes the second write fail loudly, and the caller is handed the current
 * copy so the writer can choose. These tests use a real Postgres (skipped when
 * DATABASE_URL is absent) because the guard lives in the UPDATE's WHERE clause:
 * a mock would test nothing.
 */

const hasDb = Boolean(process.env.DATABASE_URL)
const created: number[] = []

function input(overrides: Partial<DraftSaveInput> = {}): DraftSaveInput {
  return {
    title: "Conflict test",
    excerpt: "excerpt",
    category: "News",
    tags: [],
    coverImage: "",
    coverCredit: "",
    contentMd: "Body",
    sources: [],
    wordCount: 1,
    ...overrides,
  }
}

async function makeDraft(): Promise<number> {
  const rows = (await sql`
    INSERT INTO contributor_submissions (contributor_id, title, content_md, status)
    VALUES (1, 'Conflict test', 'Body', 'draft')
    RETURNING id
  `) as { id: number }[]
  const id = rows[0].id
  created.push(id)
  return id
}

describe.skipIf(!hasDb)("the version guard", () => {
  afterAll(async () => {
    for (const id of created) {
      await sql`DELETE FROM contributor_submissions WHERE id = ${id}`.catch(() => {})
    }
  })

  it("accepts a write that builds on the current version, and moves it on", async () => {
    const id = await makeDraft()
    const rows = (await sql`SELECT version FROM contributor_submissions WHERE id = ${id}`) as { version: number }[]
    const start = rows[0].version

    const outcome = await saveSubmissionDraftGuarded(id, 1, input({ title: "First" }), start)
    expect(outcome.status).toBe("saved")
    if (outcome.status !== "saved") return
    expect(outcome.row.version).toBe(start + 1)
    expect(outcome.row.title).toBe("First")
  })

  it("refuses a stale write and returns the current copy instead of overwriting it", async () => {
    const id = await makeDraft()
    const rows = (await sql`SELECT version FROM contributor_submissions WHERE id = ${id}`) as { version: number }[]
    const start = rows[0].version

    // Tab A saves first.
    const first = await saveSubmissionDraftGuarded(id, 1, input({ title: "Tab A" }), start)
    expect(first.status).toBe("saved")

    // Tab B still holds `start`: its write must not land.
    const second = await saveSubmissionDraftGuarded(id, 1, input({ title: "Tab B" }), start)
    expect(second.status).toBe("conflict")
    if (second.status !== "conflict") return
    expect(second.row.title).toBe("Tab A")
    expect(second.row.version).toBe(start + 1)

    const check = (await sql`SELECT title FROM contributor_submissions WHERE id = ${id}`) as { title: string }[]
    expect(check[0].title).toBe("Tab A")
  })

  it("lets a deliberate overwrite through once the writer has seen the conflict", async () => {
    const id = await makeDraft()
    const rows = (await sql`SELECT version FROM contributor_submissions WHERE id = ${id}`) as { version: number }[]
    const start = rows[0].version

    await saveSubmissionDraftGuarded(id, 1, input({ title: "Theirs" }), start)
    const conflict = await saveSubmissionDraftGuarded(id, 1, input({ title: "Mine" }), start)
    expect(conflict.status).toBe("conflict")
    if (conflict.status !== "conflict") return

    // "Keep mine": the client re-saves on top of the version it was just shown.
    const kept = await saveSubmissionDraftGuarded(id, 1, input({ title: "Mine" }), conflict.row.version)
    expect(kept.status).toBe("saved")
    if (kept.status !== "saved") return
    expect(kept.row.title).toBe("Mine")
  })

  it("still refuses another contributor's draft", async () => {
    const id = await makeDraft()
    const rows = (await sql`SELECT version FROM contributor_submissions WHERE id = ${id}`) as { version: number }[]
    const outcome = await saveSubmissionDraftGuarded(id, 2, input({ title: "hijack" }), rows[0].version)
    expect(outcome.status).toBe("not-found")
  })

  it("does not write a submitted draft", async () => {
    const id = await makeDraft()
    await sql`UPDATE contributor_submissions SET status = 'submitted' WHERE id = ${id}`
    const outcome = await saveSubmissionDraftGuarded(id, 1, input({ title: "late" }), null)
    expect(outcome.status).toBe("not-found")
  })

  it("keeps the unguarded path working for callers with no base version", async () => {
    const id = await makeDraft()
    const saved = await saveSubmissionDraft(id, 1, input({ title: "No guard" }))
    expect(saved?.title).toBe("No guard")
  })
})
