import { afterAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"
import { normaliseTag, normaliseTags, tagProblem, MAX_CONTRIBUTOR_TAGS } from "@/lib/studio/tags"
import { automaticReadTime, resolveReadTime, validOverride, countWords } from "@/lib/studio/read-time"
import { runChecks, type CheckMeta } from "@/lib/studio/checks"
import { saveSubmissionDraft } from "@/lib/contributors/repo"

/** Prompt 52, 1.5: tags and read time, on the submission and through approval. */

describe("tag normalisation", () => {
  it("trims, strips a leading hash and collapses whitespace", () => {
    expect(normaliseTag("  #One   Piece ")).toBe("One Piece")
    expect(normaliseTag("###")).toBe("")
  })

  it("de-duplicates case-insensitively but keeps the first capitalisation", () => {
    expect(normaliseTags(["Anime", "anime", "ANIME "])).toEqual(["Anime"])
  })

  it("splits comma-separated input and caps at five", () => {
    expect(normaliseTags(["a, b", "c", "d", "e", "f", "g"])).toEqual(["a", "b", "c", "d", "e"])
    expect(normaliseTags(["1", "2", "3", "4", "5", "6"], 3)).toEqual(["1", "2", "3"])
  })

  it("drops non-strings instead of throwing", () => {
    expect(normaliseTags([null, 4, {}, "ok"])).toEqual(["ok"])
    expect(normaliseTags("not an array")).toEqual([])
  })

  it("caps the length of a single tag", () => {
    expect(normaliseTag("x".repeat(80)).length).toBe(30)
  })

  it("reports the problem in words a writer can act on", () => {
    expect(tagProblem([])).toContain("at least one tag")
    expect(tagProblem(["a", "b", "c", "d", "e", "f"])).toContain("at most 5")
    expect(tagProblem(["ok"])).toBeNull()
  })
})

describe("read time", () => {
  it("is words / 200, rounded, never below one minute", () => {
    expect(countWords("one two three")).toBe(3)
    expect(automaticReadTime(0)).toBe(1)
    expect(automaticReadTime(100)).toBe(1)
    expect(automaticReadTime(1000)).toBe(5)
    expect(automaticReadTime(1200)).toBe(6)
  })

  it("uses a valid manual override and ignores an invalid one", () => {
    expect(resolveReadTime(1000, 12)).toBe(12)
    expect(resolveReadTime(1000, null)).toBe(5)
    expect(resolveReadTime(1000, 0)).toBe(5)
    expect(resolveReadTime(1000, 61)).toBe(5)
    expect(resolveReadTime(1000, 2.5)).toBe(5)
    expect(validOverride("9")).toBeNull()
    expect(validOverride(9)).toBe(9)
  })
})

describe("the checks mention tags", () => {
  const base: CheckMeta = {
    title: "A title that is long enough to pass the length check for search",
    excerpt: "x".repeat(140),
    category: "News",
    tags: [],
    coverImage: "https://res.cloudinary.com/demo/image/upload/cover.jpg",
    coverAlt: "A described cover image",
    coverCredit: "OtakuNaija",
    sources: [],
    role: "contributor",
  }

  it("warns, and never blocks, when there are no tags", () => {
    const report = runChecks({ type: "doc", content: [] } as never, base)
    const finding = report.findings.find((item) => item.id === "tags-missing")
    expect(finding?.severity).toBe("warn")
  })

  it("says nothing when tags are present", () => {
    const report = runChecks({ type: "doc", content: [] } as never, { ...base, tags: ["News"] })
    expect(report.findings.some((item) => item.id === "tags-missing")).toBe(false)
  })

  it("warns above the five-tag cap", () => {
    const report = runChecks({ type: "doc", content: [] } as never, {
      ...base,
      tags: ["a", "b", "c", "d", "e", "f"],
    })
    expect(report.findings.some((item) => item.id === "tags-too-many")).toBe(true)
  })
})

/**
 * Database round trip. Skipped when there is no DATABASE_URL, so a unit run on a
 * machine without Postgres stays green and says so rather than pretending.
 */
const hasDb = Boolean(process.env.DATABASE_URL)
let createdId: number | null = null

describe.skipIf(!hasDb)("a draft keeps its tags and read time", () => {
  afterAll(async () => {
    if (createdId) await sql`DELETE FROM contributor_submissions WHERE id = ${createdId}`.catch(() => {})
  })

  it("stores tags and a manual read time, and reads them back", async () => {
    const rows = (await sql`
      INSERT INTO contributor_submissions (contributor_id, title, content_md, status)
      VALUES (1, 'Read time test', 'Body', 'draft')
      RETURNING id
    `) as { id: number }[]
    createdId = rows[0]?.id ?? null
    if (!createdId) return

    const saved = await saveSubmissionDraft(createdId, 1, {
      title: "Read time test",
      excerpt: "excerpt",
      category: "News",
      tags: normaliseTags(["Anime", "anime", "Review"]),
      coverImage: "",
      coverCredit: "",
      contentMd: "Body",
      sources: [],
      wordCount: 1,
      readTimeOverride: 7,
    })
    expect(saved?.tags).toEqual(["Anime", "Review"])
    expect(saved?.read_time_override).toBe(7)

    const cleared = await saveSubmissionDraft(createdId, 1, {
      title: "Read time test",
      excerpt: "excerpt",
      category: "News",
      tags: [],
      coverImage: "",
      coverCredit: "",
      contentMd: "Body",
      sources: [],
      wordCount: 1,
      readTimeOverride: null,
    })
    expect(cleared?.read_time_override).toBeNull()
  })

  it("never lets another contributor write the read time", async () => {
    if (!createdId) return
    await saveSubmissionDraft(createdId, 2, {
      title: "hijack",
      excerpt: "",
      category: "News",
      tags: [],
      coverImage: "",
      coverCredit: "",
      contentMd: "x",
      sources: [],
      wordCount: 1,
      readTimeOverride: 30,
    })
    const rows = (await sql`SELECT read_time_override FROM contributor_submissions WHERE id = ${createdId}`) as {
      read_time_override: number | null
    }[]
    expect(rows[0]?.read_time_override).not.toBe(30)
  })

  it("has at most five tags on a normalised draft", () => {
    expect(normaliseTags(["a", "b", "c", "d", "e", "f"]).length).toBe(MAX_CONTRIBUTOR_TAGS)
  })
})
