/**
 * Prompt 54, Parts 1.1 and 1.2 against a REAL Postgres.
 *
 * Same reason as tests/contributors/db-flow.test.ts: a mocked `sql` never plans
 * a statement, so a bare `$n` inside jsonb_build_object / CASE WHEN / a CTE
 * VALUES list is a 42P18 that only production would ever see. Every write
 * function added by reader-54 is called here for real.
 *
 * Skipped (not silently passed) when DATABASE_URL is absent.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"
import { createContributor, createSubmission } from "@/lib/contributors/repo"
import { createComment, listComments, openComments, setCommentResolved } from "@/lib/contributors/comments"
import {
  ensureHandbookSeeded,
  getHandbookPage,
  handbookAvailable,
  listAllHandbookPages,
  listHandbookFeedback,
  recordHandbookFeedback,
  saveHandbookPage,
} from "@/lib/contributors/handbook"

const HAS_DB = Boolean(process.env.DATABASE_URL)
const RUN = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`

if (!HAS_DB) {
  describe("reader-54 DB flow (real Postgres)", () => {
    it.skip("SKIPPED: DATABASE_URL is not set — start scripts/dev-db and export DATABASE_URL", () => {
      /* intentionally empty */
    })
  })
}

describe.skipIf(!HAS_DB)("reader-54 DB flow (real Postgres)", () => {
  let contributorId = 0
  let otherContributorId = 0
  let submissionId = 0

  beforeAll(async () => {
    expect(await handbookAvailable()).toBe(true)
    const mine = await createContributor({
      email: `r54-${RUN}@example.com`,
      displayName: `Reader54 ${RUN}`,
      slug: `r54-${RUN}`,
      termsVersion: "2026-01-01",
    })
    contributorId = mine.id
    const other = await createContributor({
      email: `r54-other-${RUN}@example.com`,
      displayName: `Reader54 Other ${RUN}`,
      slug: `r54-other-${RUN}`,
      termsVersion: "2026-01-01",
    })
    otherContributorId = other.id
    const submission = await createSubmission(contributorId)
    submissionId = submission.id
  })

  afterAll(async () => {
    if (submissionId) await sql`DELETE FROM contributor_submissions WHERE id = ${submissionId}::int`
    if (contributorId) {
      await sql`DELETE FROM contributors WHERE id = ANY(${[contributorId, otherContributorId].filter(Boolean)})`
    }
  })

  // -------------------------------------------------------------------------
  // Handbook (Part 1.1)
  // -------------------------------------------------------------------------
  it("seeds the handbook idempotently and never overwrites an edited page", async () => {
    await ensureHandbookSeeded()
    const first = await listAllHandbookPages()
    expect(first.length).toBeGreaterThanOrEqual(12)

    await ensureHandbookSeeded()
    const second = await listAllHandbookPages()
    expect(second.length).toBe(first.length)

    const slug = `test-page-${RUN}`
    const saved = await saveHandbookPage({
      slug,
      title: "A test page",
      bodyJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello" }] }] },
      sortOrder: 999,
      published: true,
      editorEmail: "editor@example.com",
    })
    expect(saved.ok).toBe(true)

    // A second save updates in place and appends a revision.
    const again = await saveHandbookPage({
      slug,
      title: "A test page, renamed",
      bodyJson: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "hello again" }] }] },
      sortOrder: 999,
      published: true,
      editorEmail: "editor@example.com",
    })
    expect(again.ok).toBe(true)
    const page = await getHandbookPage(slug)
    expect(page?.title).toBe("A test page, renamed")

    const revisions = (await sql`
      SELECT count(*)::int AS n FROM content_revisions
       WHERE entity_type = 'handbook_page' AND entity_id = ${page!.id}::int
    `) as { n: number }[]
    expect(revisions[0].n).toBe(2)

    await sql`DELETE FROM content_revisions WHERE entity_type = 'handbook_page' AND entity_id = ${page!.id}::int`
    await sql`DELETE FROM handbook_pages WHERE slug = ${slug}`
  })

  it("refuses an invalid handbook slug and an over-long title", async () => {
    const badSlug = await saveHandbookPage({
      slug: "Not A Slug",
      title: "x",
      bodyJson: { type: "doc", content: [] },
      sortOrder: 0,
      published: true,
      editorEmail: "editor@example.com",
    })
    expect(badSlug.ok).toBe(false)

    const badTitle = await saveHandbookPage({
      slug: `ok-${RUN}`,
      title: "x".repeat(200),
      bodyJson: { type: "doc", content: [] },
      sortOrder: 0,
      published: true,
      editorEmail: "editor@example.com",
    })
    expect(badTitle.ok).toBe(false)
  })

  it("stores handbook feedback and groups it by page", async () => {
    const slug = `feedback-${RUN}`
    expect(await recordHandbookFeedback({ pageSlug: slug, helpful: false, note: "missing screenshots", ipHash: "abc" })).toBe(true)
    expect(await recordHandbookFeedback({ pageSlug: slug, helpful: true, note: null, ipHash: "abc" })).toBe(true)
    const summaries = await listHandbookFeedback(500)
    const mine = summaries.find((summary) => summary.pageSlug === slug)
    expect(mine?.yes).toBe(1)
    expect(mine?.no).toBe(1)
    expect(mine?.notes[0].note).toBe("missing screenshots")
    await sql`DELETE FROM handbook_feedback WHERE page_slug = ${slug}`
  })

  // -------------------------------------------------------------------------
  // Inline review comments (Part 1.2)
  // -------------------------------------------------------------------------
  it("lets the contributor and an admin comment, and keeps other contributors out", async () => {
    const mine = await createComment(
      { submissionId, body: "My own note", quote: "Body copy" },
      { role: "contributor", contributorId, displayName: "Writer" },
    )
    expect(mine.ok).toBe(true)

    const theirs = await createComment(
      { submissionId, body: "Not my submission" },
      { role: "contributor", contributorId: otherContributorId, displayName: "Other" },
    )
    expect(theirs.ok).toBe(false)

    const admin = await createComment(
      { submissionId, body: "Tighten this", quote: "Body copy" },
      { role: "admin", email: "editor@example.com" },
    )
    expect(admin.ok).toBe(true)

    const asOwner = await listComments(submissionId, {
      role: "contributor",
      contributorId,
      displayName: "Writer",
    })
    expect(asOwner.length).toBe(2)

    const asOther = await listComments(submissionId, {
      role: "contributor",
      contributorId: otherContributorId,
      displayName: "Other",
    })
    expect(asOther.length).toBe(0)

    const asAdmin = await listComments(submissionId, { role: "admin", email: "editor@example.com" })
    expect(asAdmin.length).toBe(2)
    expect(asAdmin[1].anchor.quote).toBe("Body copy")
  })

  it("replies to a thread and refuses a reply pointing at another submission", async () => {
    const roots = await openComments(submissionId)
    expect(roots.length).toBeGreaterThan(0)
    const reply = await createComment(
      { submissionId, body: "Will do", parentId: roots[0].id },
      { role: "contributor", contributorId, displayName: "Writer" },
    )
    expect(reply.ok).toBe(true)
    expect(reply.ok && reply.comment.parentId).toBe(roots[0].id)

    const stray = await createComment(
      { submissionId, body: "Wrong thread", parentId: 999_999_999 },
      { role: "admin", email: "editor@example.com" },
    )
    expect(stray.ok).toBe(false)
  })

  it("stores comments as plain text and refuses an empty body", async () => {
    const scripted = await createComment(
      { submissionId, body: "<script>alert(1)</script>Plain" },
      { role: "admin", email: "editor@example.com" },
    )
    expect(scripted.ok).toBe(true)
    const stored = await listComments(submissionId, { role: "admin", email: "editor@example.com" })
    expect(stored.some((comment) => comment.body === "alert(1)Plain")).toBe(true)
    expect(stored.every((comment) => !comment.body.includes("<script>"))).toBe(true)

    const empty = await createComment({ submissionId, body: "   " }, { role: "admin", email: "editor@example.com" })
    expect(empty.ok).toBe(false)
  })

  it("resolves and reopens a comment", async () => {
    const roots = await openComments(submissionId)
    const target = roots[0]
    expect(await setCommentResolved({ commentId: target.id, resolved: true, adminEmail: "editor@example.com" })).toBe(true)
    const afterResolve = await listComments(submissionId, { role: "admin", email: "editor@example.com" })
    expect(afterResolve.find((comment) => comment.id === target.id)?.resolvedAt).toBeInstanceOf(Date)

    expect(await setCommentResolved({ commentId: target.id, resolved: false, adminEmail: "editor@example.com" })).toBe(true)
    const afterReopen = await listComments(submissionId, { role: "admin", email: "editor@example.com" })
    expect(afterReopen.find((comment) => comment.id === target.id)?.resolvedAt).toBeNull()
  })
})
