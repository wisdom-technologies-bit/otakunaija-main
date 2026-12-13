/**
 * Parts 3 and 4 against a REAL Postgres.
 *
 * Same reason as tests/contributors/db-flow.test.ts: the statements these
 * functions send must actually be planned and run, so a missing cast or a
 * constraint that refuses a legitimate status fails here rather than in
 * production. Skipped (not silently passed) when DATABASE_URL is absent.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"
import { applyTransition, listTransitions, dueScheduledSubmissions } from "@/lib/studio/workflow-repo"
import { addPostUpdate, listPostUpdates, editPostUpdate } from "@/lib/studio/corrections"
import { createErrorReport, listErrorReports, setErrorReportStatus } from "@/lib/studio/error-reports"
import { publishScheduledSubmission } from "@/lib/contributors/scheduled-publish"

const HAS_DB = Boolean(process.env.DATABASE_URL)

if (!HAS_DB) {
  describe("reader-54 parts 3 and 4 (real Postgres)", () => {
    it.skip("SKIPPED: DATABASE_URL is not set — start scripts/dev-db and export DATABASE_URL to run these", () => {
      /* intentionally empty */
    })
  })
} else {
  let contributorId = 0
  const submissionIds: number[] = []
  const postSlugs: string[] = []

  beforeAll(async () => {
    const rows = await sql`
      INSERT INTO contributors (email, slug, display_name, status, trust_level)
      VALUES (${`part34-${Date.now()}@example.com`}::text,
              ${`part34-${Date.now().toString(36)}`}::text,
              'Part 34 Writer', 'active', 1)
      RETURNING id
    `
    contributorId = Number(rows[0].id)
  })

  afterAll(async () => {
    for (const id of submissionIds) {
      await sql`DELETE FROM contributor_submissions WHERE id = ${id}::int`
    }
    for (const slug of postSlugs) {
      await sql`DELETE FROM posts WHERE slug = ${slug}::text`
      await sql`DELETE FROM post_slug_tombstones WHERE slug = ${slug}::text`
    }
    if (contributorId) await sql`DELETE FROM contributors WHERE id = ${contributorId}::int`
  })

  async function newSubmission(status: string, scheduledFor: Date | null = null): Promise<number> {
    const rows = await sql`
      INSERT INTO contributor_submissions
        (contributor_id, title, excerpt, content_md, category, tags, status, word_count,
         scheduled_for, submitted_at)
      VALUES
        (${contributorId}::int, 'Part 34 test piece', 'An excerpt long enough to be valid here.',
         '# Heading\n\nSome words that make up a body of text for the test article.',
         'News', ARRAY['Test']::text[], ${status}::text, 40, ${scheduledFor}::timestamptz, now())
      RETURNING id
    `
    const id = Number(rows[0].id)
    submissionIds.push(id)
    return id
  }

  describe("the status machine, against the real constraint", () => {
    it("refuses an approval from a contributor and writes nothing", async () => {
      const id = await newSubmission("submitted")
      const result = await applyTransition({ submissionId: id, to: "approved", actor: "contributor" })
      expect(result.ok).toBe(false)

      const rows = await sql`SELECT status FROM contributor_submissions WHERE id = ${id}::int`
      expect(rows[0].status).toBe("submitted")
    })

    it("approves, schedules and records every move", async () => {
      const id = await newSubmission("submitted")
      expect((await applyTransition({ submissionId: id, to: "approved", actor: "admin", actorName: "desk@example.com" })).ok).toBe(true)

      const when = new Date(Date.now() + 60 * 60 * 1000)
      const scheduled = await applyTransition({
        submissionId: id,
        to: "scheduled",
        actor: "admin",
        actorName: "desk@example.com",
        scheduledFor: when,
      })
      expect(scheduled.ok).toBe(true)

      const rows = await sql`SELECT status, scheduled_for FROM contributor_submissions WHERE id = ${id}::int`
      expect(rows[0].status).toBe("scheduled")
      // Postgres keeps whole seconds here; compare at that precision.
      expect(new Date(String(rows[0].scheduled_for)).getTime()).toBe(Math.floor(when.getTime() / 1000) * 1000)

      const audit = await listTransitions(id)
      expect(audit.map((row) => row.toStatus)).toEqual(["scheduled", "approved"])
      expect(audit.every((row) => row.actorType === "admin")).toBe(true)
    })

    it("refuses to schedule into the past", async () => {
      const id = await newSubmission("approved")
      const result = await applyTransition({
        submissionId: id,
        to: "scheduled",
        actor: "admin",
        scheduledFor: new Date(Date.now() - 60_000),
      })
      expect(result.ok).toBe(false)
    })
  })

  describe("the publisher", () => {
    it("publishes a due submission and leaves a future one alone", async () => {
      const dueId = await newSubmission("scheduled", new Date(Date.now() - 60_000))
      const laterId = await newSubmission("scheduled", new Date(Date.now() + 86_400_000))

      const due = await dueScheduledSubmissions(new Date(), 50)
      expect(due.map((row) => row.id)).toContain(dueId)
      expect(due.map((row) => row.id)).not.toContain(laterId)

      const outcome = await publishScheduledSubmission(dueId)
      expect(outcome.ok).toBe(true)
      if (outcome.ok) postSlugs.push(outcome.slug)

      const submission = await sql`SELECT status, post_id FROM contributor_submissions WHERE id = ${dueId}::int`
      expect(submission[0].status).toBe("published")
      expect(Number(submission[0].post_id)).toBeGreaterThan(0)

      const post = await sql`SELECT title, published_at FROM posts WHERE id = ${Number(submission[0].post_id)}::int`
      expect(post[0].title).toBe("Part 34 test piece")
      expect(new Date(String(post[0].published_at)).getTime()).toBeLessThanOrEqual(Date.now())

      // Not due: nothing happens, and it says why.
      const early = await publishScheduledSubmission(laterId)
      expect(early.ok).toBe(false)
      const stillScheduled = await sql`SELECT status FROM contributor_submissions WHERE id = ${laterId}::int`
      expect(stillScheduled[0].status).toBe("scheduled")
    })
  })

  describe("corrections and updates", () => {
    it("moves the Updated date for updates and corrections, never for a clarification", async () => {
      const rows = await sql`
        INSERT INTO posts (slug, title, excerpt, content, category, author, tags,
                           featured, trending, views, read_time, published_at, created_at)
        VALUES (${`part34-post-${Date.now()}`}::text, 'Part 34 post', 'Excerpt here for the post.',
                'Body', 'News', 'Desk', ARRAY['Test']::text[], false, false, 0, 3,
                now() - INTERVAL '2 days', now() - INTERVAL '2 days')
        RETURNING id, slug
      `
      const postId = Number(rows[0].id)
      postSlugs.push(String(rows[0].slug))

      const before = await sql`SELECT last_modified_at FROM posts WHERE id = ${postId}::int`
      expect(before[0].last_modified_at).toBeNull()


      const doc = (text: string) => ({
        type: "doc",
        content: [{ type: "paragraph", content: [{ type: "text", text }] }],
      })

      const update = await addPostUpdate({
        postId,
        kind: "update",
        bodyJson: doc("The trailer dropped."),
        createdBy: "desk@example.com",
      })
      expect(update.ok).toBe(true)
      // Part 3.1: an update moves the story on, so it moves the date too.
      const afterUpdate = await sql`SELECT last_modified_at FROM posts WHERE id = ${postId}::int`
      expect(afterUpdate[0].last_modified_at).not.toBeNull()

      const correction = await addPostUpdate({
        postId,
        kind: "correction",
        summary: "Wrong studio named",
        bodyJson: doc("An earlier version named the wrong studio."),
        createdBy: "desk@example.com",
      })
      expect(correction.ok).toBe(true)
      const afterCorrection = await sql`SELECT last_modified_at FROM posts WHERE id = ${postId}::int`
      expect(afterCorrection[0].last_modified_at).not.toBeNull()

      const listed = await listPostUpdates(postId)
      expect(listed.map((row) => row.kind)).toEqual(["correction", "update"])

      // Append-only: inside the ten-minute window the entry can be corrected.
      if (correction.ok) {
        const edited = await editPostUpdate({
          id: correction.update.id,
          summary: "Wrong studio named",
          bodyJson: doc("An earlier version named the wrong studio. It was MAPPA."),
        })
        expect(edited.ok).toBe(true)
        const afterEdit = await listPostUpdates(postId)
        expect(afterEdit.find((row) => row.kind === "correction")?.bodyText).toContain("MAPPA")
      }

      // A clarification changes no facts, so the article's date must not move.
      const stampBefore = await sql`SELECT last_modified_at FROM posts WHERE id = ${postId}::int`
      await addPostUpdate({
        postId,
        kind: "clarification",
        bodyJson: doc("The first paragraph was ambiguous about the release window."),
        createdBy: "desk@example.com",
      })
      const stampAfter = await sql`SELECT last_modified_at FROM posts WHERE id = ${postId}::int`
      expect(String(stampAfter[0].last_modified_at)).toBe(String(stampBefore[0].last_modified_at))
    })
  })

  describe("error reports", () => {
    it("files a report and resolves it", async () => {
      const slug = `part34-report-${Date.now()}`
      const created = await createErrorReport({
        postId: null,
        postSlug: slug,
        message: "The second paragraph repeats itself.",
        contact: "reader@example.com",
        pageUrl: `https://otakunaija.name.ng/blog/${slug}`,
        ipHash: "deadbeef",
      })
      expect(created.ok).toBe(true)

      const open = await listErrorReports("new", 200)
      const mine = open.find((row) => row.postSlug === slug)
      expect(mine).toBeTruthy()
      if (!mine) return

      const outcome = await setErrorReportStatus({ id: mine.id, status: "accepted", handledBy: "desk@example.com" })
      expect(outcome.ok).toBe(true)
      const accepted = await listErrorReports("accepted", 200)
      const again = accepted.find((row) => row.postSlug === slug)
      expect(again?.handledBy).toBe("desk@example.com")

      await sql`DELETE FROM error_reports WHERE post_slug = ${slug}::text`
    })

    it("refuses a one-word report", async () => {
      const result = await createErrorReport({ postId: null, postSlug: "anything", message: "no", ipHash: null })
      expect(result.ok).toBe(false)
    })
  })
}
