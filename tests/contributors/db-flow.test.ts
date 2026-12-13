/**
 * End-to-end writes against a REAL Postgres.
 *
 * WHY THIS EXISTS
 * Every other contributor/studio test mocks `sql`, so a statement is never sent
 * to Postgres. That hid a whole class of bug: a bare `$n` inside
 * `jsonb_build_object(...)` (and friends) cannot be typed at plan time, and
 * Postgres answers 42P18 "could not determine data type of parameter $n" — a
 * 500 in production the moment the path is pressed, and green unit tests.
 *
 * These tests call the real functions, so the real statement is planned and
 * executed. A missing cast fails here, not in production.
 *
 * Run against the local harness (scripts/dev-db):
 *   DATABASE_URL=postgres://otaku@127.0.0.1:55432/otakunaija npx vitest run tests/contributors/db-flow.test.ts
 *
 * Skipped (not silently passed) when DATABASE_URL is absent, so `pnpm test` on a
 * machine with no database stays green and says why.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"

import {
  createContributor,
  createSubmission,
  saveSubmissionDraft,
  saveSubmissionDraftGuarded,
  submitSubmission,
  withdrawSubmission,
  createEditSubmission,
  createLoginToken,
  findLoginToken,
  consumeLoginToken,
  deleteExpiredLoginTokens,
  recordContributorLogin,
  bumpContributorSessionVersion,
  setContributorStatus,
  setContributorTrustLevel,
  setContributorNotes,
  updateContributorProfile,
  deleteContributorAccount,
  deleteDraft,
  duplicateSubmission,
  listSubmissionEvents,
  getSubmissionForContributor,
  type DraftSaveInput,
  type SubmissionSimilarity,
} from "@/lib/contributors/repo"
import {
  approveAndPublish,
  requestChanges,
  rejectSubmission,
  unpublishContributorPost,
} from "@/lib/contributors/publish"
import { notifyContributor, notifyTermsChanged } from "@/lib/studio/notifications"
import { recordRevision, listRevisionSummaries } from "@/lib/studio/revisions"
import { recordMediaAsset, listMediaAssets, setMediaAssetText } from "@/lib/studio/media-assets"
import { recordSlugChange, resolveSlugRedirect } from "@/lib/studio/slug-redirects"
import { recordViewEvent, aggregateDailyQualifiedViews, pruneRawViewEvents } from "@/lib/contributors/view-events"

const HAS_DB = Boolean(process.env.DATABASE_URL)

if (!HAS_DB) {
  describe("contributor DB flow (real Postgres)", () => {
    it.skip("SKIPPED: DATABASE_URL is not set — start scripts/dev-db and export DATABASE_URL to run these", () => {
      /* intentionally empty */
    })
  })
}

/** A unique tag per run, so repeated runs never collide on unique columns. */
const RUN = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4).toString(36)}`

/**
 * DraftSaveInput plus the `similarity` payload submitSubmission requires, so one
 * helper can feed both the draft writers and the submit path.
 */
function draftInput(
  over: Partial<DraftSaveInput> = {},
): DraftSaveInput & { similarity: SubmissionSimilarity } {
  return {
    title: `Test article ${RUN}`,
    excerpt: "An excerpt for the DB flow test.",
    category: "News",
    tags: ["anime", "test"],
    coverImage: "https://cdn.example.com/cover.jpg",
    coverCredit: "Test Photographer",
    contentMd: "# Heading\n\nBody copy with a [link](https://example.com \"A link title\").",
    sources: [{ url: "https://example.com", label: "Example" }],
    wordCount: 812,
    similarity: {},
    ...over,
  }
}

const studioDoc = {
  type: "doc",
  content: [
    { type: "heading", attrs: { level: 1 }, content: [{ type: "text", text: "Heading" }] },
    { type: "paragraph", content: [{ type: "text", text: "Body copy." }] },
  ],
}

describe.skipIf(!HAS_DB)("contributor DB flow (real Postgres)", () => {
  let contributorId: number

  beforeAll(async () => {
    const row = await createContributor({
      email: `db-flow-${RUN}@example.com`,
      displayName: `DB Flow ${RUN}`,
      slug: `db-flow-${RUN}`,
      termsVersion: "2026-01-01",
    })
    contributorId = row.id
    expect(contributorId).toBeGreaterThan(0)
  })

  afterAll(async () => {
    if (!contributorId) return
    // Posts survive account deletion by design; clear them so reruns stay clean.
    await sql`DELETE FROM posts WHERE contributor_id = ${contributorId}`
    await sql`DELETE FROM studio_slug_redirects WHERE from_slug LIKE ${`db-flow-${RUN}%`}`
    await deleteContributorAccount(contributorId)
  })

  it("creates a draft submission", async () => {
    const row = await createSubmission(contributorId)
    expect(row.status).toBe("draft")
    expect(row.contributor_id).toBe(contributorId)
  })

  it("saves a draft without content_json and without a read-time override", async () => {
    const sub = await createSubmission(contributorId)
    const saved = await saveSubmissionDraft(sub.id, contributorId, draftInput())
    expect(saved).not.toBeNull()
    expect(saved!.title).toContain("Test article")
    expect(saved!.content_json).toBeNull()
    expect(saved!.read_time_override).toBeNull()
  })

  it("saves a draft WITH content_json and a read-time override", async () => {
    const sub = await createSubmission(contributorId)
    const saved = await saveSubmissionDraft(
      sub.id,
      contributorId,
      draftInput({ contentJson: studioDoc, readTimeOverride: 9 }),
    )
    expect(saved).not.toBeNull()
    expect(saved!.content_json).toMatchObject({ type: "doc" })
    expect(saved!.read_time_override).toBe(9)
  })

  it("refuses a stale guarded save with a conflict", async () => {
    const sub = await createSubmission(contributorId)
    const first = await saveSubmissionDraftGuarded(sub.id, contributorId, draftInput(), sub.version)
    expect(first.status).toBe("saved")
    const stale = await saveSubmissionDraftGuarded(
      sub.id,
      contributorId,
      draftInput({ title: "Stale write" }),
      sub.version, // version has moved on
    )
    expect(stale.status).toBe("conflict")
  })

  // -------------------------------------------------------------------------
  // THE PRODUCTION BUG: submitSubmission, jsonb_build_object('word_count', $n)
  // -------------------------------------------------------------------------
  it("submits a draft for review (42P18 regression: word_count is cast)", async () => {
    const sub = await createSubmission(contributorId)
    await saveSubmissionDraft(sub.id, contributorId, draftInput({ wordCount: 812 }))

    const submitted = await submitSubmission(sub.id, contributorId, {
      ...draftInput({ wordCount: 812 }),
      slug: `test-article-${RUN}`,
      readTimeOverride: 7,
    })

    expect(submitted).not.toBeNull()
    expect(submitted!.status).toBe("submitted")
    expect(submitted!.word_count).toBe(812)
    expect(submitted!.submitted_at).not.toBeNull()

    // The event row proves the jsonb_build_object actually ran and typed its args.
    const events = await listSubmissionEvents(sub.id)
    const event = events.find((e) => e.action === "submitted")
    expect(event).toBeDefined()
    expect(event!.actor).toBe(String(contributorId))
    expect(event!.detail).toMatchObject({ word_count: 812 })
    // Cast to ::int keeps it a JSON number, not a string.
    expect(typeof (event!.detail as Record<string, unknown>).word_count).toBe("number")
  })

  // -------------------------------------------------------------------------
  // Second bug: requestChanges, jsonb_build_object('note', $n)
  // -------------------------------------------------------------------------
  it("lets an admin request changes (42P18 regression: note is cast)", async () => {
    const sub = await createSubmission(contributorId)
    await saveSubmissionDraft(sub.id, contributorId, draftInput())
    await submitSubmission(sub.id, contributorId, {
      ...draftInput(),
      slug: `test-article-${RUN}-rc`,
    })

    const ok = await requestChanges({
      submissionId: sub.id,
      contributorId,
      adminEmail: "admin@otakunaija.test",
      note: "Please add a source for the box office figure.",
    })
    expect(ok).toBe(true)

    const row = await getSubmissionForContributor(sub.id, contributorId)
    expect(row!.status).toBe("changes_requested")
    expect(row!.editor_note).toContain("box office")

    const events = await listSubmissionEvents(sub.id)
    const event = events.find((e) => e.action === "changes_requested")
    expect(event!.detail).toMatchObject({ note: "Please add a source for the box office figure." })
  })

  it("lets the contributor resubmit after changes were requested", async () => {
    const sub = await createSubmission(contributorId)
    await saveSubmissionDraft(sub.id, contributorId, draftInput())
    await submitSubmission(sub.id, contributorId, { ...draftInput(), slug: `test-article-${RUN}-rs1` })
    await requestChanges({
      submissionId: sub.id,
      contributorId,
      adminEmail: "admin@otakunaija.test",
      note: "Needs work.",
    })

    const edited = await saveSubmissionDraft(sub.id, contributorId, draftInput({ title: "Revised title" }))
    expect(edited!.status).toBe("changes_requested")

    const again = await submitSubmission(sub.id, contributorId, {
      ...draftInput({ title: "Revised title" }),
      slug: `test-article-${RUN}-rs1`,
    })
    expect(again!.status).toBe("submitted")
    expect(again!.version).toBeGreaterThan(sub.version)
  })

  // -------------------------------------------------------------------------
  // Third bug: rejectSubmission, jsonb_build_object('reason', $n)
  // -------------------------------------------------------------------------
  it("lets an admin reject a submission (42P18 regression: reason is cast)", async () => {
    const sub = await createSubmission(contributorId)
    await saveSubmissionDraft(sub.id, contributorId, draftInput())
    await submitSubmission(sub.id, contributorId, { ...draftInput(), slug: `test-article-${RUN}-rj` })

    const ok = await rejectSubmission({
      submissionId: sub.id,
      contributorId,
      adminEmail: "admin@otakunaija.test",
      reason: "Off-topic for the site.",
    })
    expect(ok).toBe(true)

    const row = await getSubmissionForContributor(sub.id, contributorId)
    expect(row!.status).toBe("rejected")

    const events = await listSubmissionEvents(sub.id)
    const event = events.find((e) => e.action === "rejected")
    expect(event!.detail).toMatchObject({ reason: "Off-topic for the site." })
  })

  it("withdraws a submitted article", async () => {
    const sub = await createSubmission(contributorId)
    await saveSubmissionDraft(sub.id, contributorId, draftInput())
    await submitSubmission(sub.id, contributorId, { ...draftInput(), slug: `test-article-${RUN}-wd` })

    const ok = await withdrawSubmission(sub.id, contributorId)
    expect(ok).toBe(true)

    const row = await getSubmissionForContributor(sub.id, contributorId)
    expect(row!.status).toBe("withdrawn")

    const events = await listSubmissionEvents(sub.id)
    const event = events.find((e) => e.action === "withdrawn")
    expect(event!.actor).toBe(String(contributorId))
  })

  // -------------------------------------------------------------------------
  // Fourth bug: approveAndPublish, jsonb_build_object('edited_by_editor', $n)
  // -------------------------------------------------------------------------
  it("approves and publishes a NEW post (42P18 regression: edited_by_editor is cast)", async () => {
    const sub = await createSubmission(contributorId)
    await saveSubmissionDraft(sub.id, contributorId, draftInput({ readTimeOverride: 6 }))
    const submitted = await submitSubmission(sub.id, contributorId, {
      ...draftInput({ readTimeOverride: 6 }),
      slug: `db-flow-${RUN}-published`,
    })
    expect(submitted).not.toBeNull()

    const outcome = await approveAndPublish({
      submission: submitted!,
      contributorDisplayName: `DB Flow ${RUN}`,
      adminEmail: "admin@otakunaija.test",
      edits: { editorNote: "Light copy edit." },
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    expect(outcome.postId).toBeGreaterThan(0)

    const posts = (await sql`
      SELECT id, slug, title, author, read_time, contributor_id, submission_id
        FROM posts WHERE id = ${outcome.postId}
    `) as unknown as {
      id: number
      slug: string
      title: string
      author: string
      read_time: number
      contributor_id: number | null
      submission_id: number | null
    }[]
    expect(posts).toHaveLength(1)
    expect(posts[0].contributor_id).toBe(contributorId)
    expect(posts[0].submission_id).toBe(sub.id)
    // The contributor's manual read time survives approval.
    expect(posts[0].read_time).toBe(6)

    const events = await listSubmissionEvents(sub.id)
    const approved = events.find((e) => e.action === "approved")
    expect(approved).toBeDefined()
    expect(approved!.detail).toMatchObject({ post_id: outcome.postId })
    expect(typeof (approved!.detail as Record<string, unknown>).edited_by_editor).toBe("boolean")
  })

  it("creates an edit submission and approves it in place (edit path cast)", async () => {
    const posts = (await sql`
      SELECT id, title, excerpt, content, category, tags, cover_image
        FROM posts WHERE contributor_id = ${contributorId} ORDER BY id DESC LIMIT 1
    `) as unknown as {
      id: number
      title: string
      excerpt: string
      content: string
      category: string
      tags: string[] | null
      cover_image: string | null
    }[]
    expect(posts).toHaveLength(1)
    const post = posts[0]

    const edit = await createEditSubmission(contributorId, post)
    expect(edit.post_id).toBe(post.id)
    expect(edit.status).toBe("draft")

    await saveSubmissionDraft(edit.id, contributorId, draftInput({ title: `${post.title} (updated)` }))
    const submitted = await submitSubmission(edit.id, contributorId, {
      ...draftInput({ title: `${post.title} (updated)` }),
      slug: post.title,
    })
    expect(submitted!.post_id).toBe(post.id)

    const outcome = await approveAndPublish({
      submission: submitted!,
      contributorDisplayName: `DB Flow ${RUN}`,
      adminEmail: "admin@otakunaija.test",
      edits: { editorNote: "Editor tweaked the intro." },
    })
    expect(outcome.ok).toBe(true)
    if (!outcome.ok) return
    // The edit path updates the existing post rather than creating a second one.
    expect(outcome.postId).toBe(post.id)

    const events = await listSubmissionEvents(edit.id)
    const approved = events.find((e) => e.action === "approved")
    expect(approved).toBeDefined()
    expect(typeof (approved!.detail as Record<string, unknown>).edited_by_editor).toBe("boolean")
  })

  it("unpublishes a contributor post", async () => {
    const posts = (await sql`
      SELECT id FROM posts WHERE contributor_id = ${contributorId} ORDER BY id DESC LIMIT 1
    `) as unknown as { id: number }[]
    const subs = (await sql`
      SELECT id FROM contributor_submissions
       WHERE contributor_id = ${contributorId} AND status = 'approved' AND post_id IS NOT NULL
       ORDER BY id DESC LIMIT 1
    `) as unknown as { id: number }[]
    expect(posts.length).toBe(1)
    expect(subs.length).toBe(1)

    const outcome = await unpublishContributorPost({
      submissionId: subs[0].id,
      contributorId,
      adminEmail: "admin@otakunaija.test",
    })
    expect(outcome.ok).toBe(true)

    const after = (await sql`SELECT id FROM posts WHERE id = ${posts[0].id}`) as unknown as { id: number }[]
    expect(after).toHaveLength(0)

    // Prompt 54 Part 4.6: the words are not thrown away. The document is in the
    // archive store, the slug is tombstoned, and the submission says archived.
    const archived = (await sql`
      SELECT slug, title, content FROM post_archive WHERE post_id = ${posts[0].id} ORDER BY id DESC LIMIT 1
    `) as unknown as { slug: string; title: string; content: string }[]
    expect(archived).toHaveLength(1)
    expect(archived[0].title.length).toBeGreaterThan(0)

    const tombstones = (await sql`
      SELECT slug FROM post_slug_tombstones WHERE post_id = ${posts[0].id}
    `) as unknown as { slug: string }[]
    expect(tombstones.map((row) => row.slug)).toContain(archived[0].slug)

    const status = (await sql`
      SELECT status FROM contributor_submissions WHERE id = ${subs[0].id}
    `) as unknown as { status: string }[]
    expect(status[0].status).toBe("archived")

    const events = await listSubmissionEvents(subs[0].id)
    expect(events.some((e) => e.action === "archived")).toBe(true)
  })

  it("inserts a notification", async () => {
    await notifyContributor({
      contributorId,
      kind: "changes_requested",
      title: "Your article needs changes",
      body: "An editor left a note.",
      href: "/contributor/articles",
    })
    const rows = (await sql`
      SELECT kind, title, href FROM contributor_notifications
       WHERE contributor_id = ${contributorId} ORDER BY id DESC LIMIT 1
    `) as unknown as { kind: string; title: string; href: string }[]
    expect(rows).toHaveLength(1)
    expect(rows[0].kind).toBe("changes_requested")
  })

  it("inserts a revision and lists it", async () => {
    const sub = await createSubmission(contributorId)
    const ok = await recordRevision({
      entityType: "submission",
      entityId: sub.id,
      contributorId,
      version: 1,
      title: "Revision title",
      excerpt: "Revision excerpt",
      contentJson: studioDoc,
      contentMd: "# Revision\n\nBody.",
      wordCount: 3,
      reason: "manual_save",
    })
    expect(ok).toBe(true)

    const list = await listRevisionSummaries("submission", sub.id, "# Revision\n\nBody.")
    expect(list.length).toBeGreaterThan(0)
    expect(list[0].wordCount).toBe(3)
  })

  it("records a media asset and updates its alt text", async () => {
    const asset = await recordMediaAsset(
      {
        publicId: `db-flow/${RUN}/cover`,
        url: "https://cdn.example.com/db-flow.jpg",
        kind: "cover",
        format: "jpg",
        width: 1200,
        height: 630,
        bytes: 34567,
      },
      { role: "contributor", contributorId },
    )
    expect(asset).not.toBeNull()

    expect(await setMediaAssetText(asset!.id, { alt: "A test image", credit: "Test" })).toBe(true)

    const stored = (await sql`
      SELECT alt, credit FROM studio_media_assets WHERE id = ${asset!.id}
    `) as unknown as { alt: string; credit: string }[]
    expect(stored[0].alt).toBe("A test image")

    const list = await listMediaAssets({ limit: 5 })
    expect(list?.some((row) => row.publicId === `db-flow/${RUN}/cover`)).toBe(true)
  })

  it("records a slug change and resolves it", async () => {
    const created = (await sql`
      INSERT INTO posts (slug, title) VALUES (${`db-flow-${RUN}-slug`}, 'Slug test') RETURNING id
    `) as unknown as { id: number }[]
    const from = `db-flow-${RUN}-old`
    const to = `db-flow-${RUN}-new`
    const ok = await recordSlugChange(created[0].id, from, to)
    expect(ok).toBe(true)

    const resolved = await resolveSlugRedirect(from)
    expect(resolved?.toSlug).toBe(to)
  })

  it("records a view event, aggregates it and prunes old rows", async () => {
    const posts = (await sql`
      INSERT INTO posts (slug, title, contributor_id)
      VALUES (${`db-flow-${RUN}-views`}, 'Views test', ${contributorId})
      RETURNING id
    `) as unknown as { id: number }[]
    const postId = posts[0].id

    await recordViewEvent({
      postId,
      day: new Date().toISOString().slice(0, 10),
      visitorHash: `${RUN}${"0".repeat(64)}`.slice(0, 64),
      qualified: true,
      dwellMs: 12000,
      reason: null,
    })

    const agg = await aggregateDailyQualifiedViews()
    expect(agg.rows).toBeGreaterThan(0)

    const rollup = (await sql`
      SELECT qualified_uniques FROM post_daily_qualified_views WHERE post_id = ${postId}
    `) as unknown as { qualified_uniques: number }[]
    expect(rollup[0].qualified_uniques).toBe(1)

    const pruned = await pruneRawViewEvents(0)
    expect(pruned.deleted).toBeGreaterThanOrEqual(0)
  })

  it("writes the contributor admin fields", async () => {
    await recordContributorLogin(contributorId, "2026-02-02")
    await bumpContributorSessionVersion(contributorId)
    await setContributorTrustLevel(contributorId, 1)
    await setContributorNotes(contributorId, "Notes from the DB flow test.")
    await updateContributorProfile(contributorId, {
      displayName: `DB Flow ${RUN} Renamed`,
      slug: `db-flow-${RUN}`,
      bio: "A bio.",
      country: "NG",
      airtmEmail: "pay@example.com",
      links: [{ url: "https://example.com", label: "Site" }],
    })
    await setContributorStatus(contributorId, "active")

    const rows = (await sql`
      SELECT display_name, trust_level, notes, country, airtm_email, terms_version
        FROM contributors WHERE id = ${contributorId}
    `) as unknown as {
      display_name: string
      trust_level: number
      notes: string
      country: string
      airtm_email: string
      terms_version: string
    }[]
    expect(rows[0].display_name).toContain("Renamed")
    expect(rows[0].trust_level).toBe(1)
    expect(rows[0].country).toBe("NG")
    expect(rows[0].terms_version).toBe("2026-02-02")
  })

  it("creates, finds and consumes a login token", async () => {
    const tokenHash = `${RUN}${Math.random().toString(16).slice(2)}`.padEnd(64, "0").slice(0, 64).replace(/[^0-9a-f]/g, "0")
    await createLoginToken({
      contributorId,
      email: `db-flow-${RUN}@example.com`,
      tokenHash,
      expiresAt: new Date(Date.now() + 60_000),
      ipHash: `ip-${RUN}`,
    })

    const found = await findLoginToken(tokenHash)
    expect(found?.contributorId).toBe(contributorId)

    const consumed = await consumeLoginToken(tokenHash)
    expect(consumed).toBe(contributorId)
    // Replay is impossible.
    expect(await consumeLoginToken(tokenHash)).toBeNull()

    await deleteExpiredLoginTokens()
  })

  it("duplicates and deletes a draft", async () => {
    const sub = await createSubmission(contributorId)
    await saveSubmissionDraft(sub.id, contributorId, draftInput())

    const copy = await duplicateSubmission(sub.id, contributorId)
    expect(copy).not.toBeNull()
    expect(copy!.status).toBe("draft")
    expect(copy!.title).toContain("(copy)")

    expect(await deleteDraft(copy!.id, contributorId)).toBe(true)
    expect(await deleteDraft(sub.id, contributorId)).toBe(true)
  })

  it("notifies everyone about a terms change", async () => {
    const count = await notifyTermsChanged("2026-03-03")
    expect(count).toBeGreaterThanOrEqual(1)
  })
})
