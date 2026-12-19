import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { sql } from "@/lib/db"
import {
  cleanSynopsis,
  recordFromCharacter,
  recordFromEvent,
  recordFromGenre,
  recordFromMedia,
  recordFromStaff,
  recordFromStudio,
  type SyncRecord,
} from "@/lib/entities/anilist-map"
import { refreshEntities, syncAniList, upsertAniListRecord } from "@/lib/entities/anilist-sync"
import { EVENT_SEED } from "@/lib/entities/events-seed"
import type { SafeFetchTransport, TransportResponse } from "@/lib/net/safe-fetch"

/**
 * The AniList importer.
 *
 * Two halves, on purpose. The mapping half is pure and needs no database, so it
 * pins exactly which columns a record carries: that is the bug this file was
 * written for (rows arrived with a summary, no synopsis, no image and no MAL
 * id). The writing half runs against the local Postgres and pins the rules a
 * sweep must never break: a human's summary survives, facts merge, and one
 * AniList studio cannot exist twice under two types.
 */

const suffix = Date.now().toString(36)
const createdIds: number[] = []

function response(body: unknown, status = 200): TransportResponse {
  const text = JSON.stringify(body)
  return {
    status,
    headers: new Headers({ "content-type": "application/json" }),
    body: (async function* () {
      yield new TextEncoder().encode(text)
    })(),
  }
}

/** Serves one canned AniList answer, so no test touches the network. */
function transportFor(body: unknown): SafeFetchTransport {
  return async () => response(body)
}

const MEDIA_NODE = {
  id: 910001,
  idMal: 555001,
  title: { romaji: "Shingeki no Kyojin", english: "Attack on Titan", native: "進撃の巨人" },
  synonyms: ["SnK", "AoT", "Ataque a los Titanes"],
  format: "TV",
  status: "FINISHED",
  episodes: 25,
  duration: 24,
  seasonYear: 2013,
  startDate: { year: 2013 },
  source: "MANGA",
  genres: ["Action", "Drama", "Fantasy", "Mystery"],
  averageScore: 85,
  coverImage: { extraLarge: "https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx16498.jpg" },
  description:
    "Several hundred years ago, humans were nearly exterminated by titans.<br><br>Eren vows that he will ~!wipe them out!~ and see the world.",
  siteUrl: "https://anilist.co/anime/16498",
  studios: { nodes: [{ id: 858, name: "Wit Studio" }, { id: 4, name: "Production I.G" }] },
}

describe("an AniList media record fills every column the table has", () => {
  const record = recordFromMedia("anime", MEDIA_NODE)!

  it("keeps the names, the native title and the aliases", () => {
    expect(record.type).toBe("anime")
    expect(record.name).toBe("Attack on Titan")
    expect(record.nativeName).toBe("進撃の巨人")
    expect(record.aliases).toContain("Shingeki no Kyojin")
    expect(record.aliases).toContain("AoT")
    // The chosen name is not repeated as its own alias.
    expect(record.aliases).not.toContain("Attack on Titan")
  })

  it("carries the ids, the cover and the source page", () => {
    expect(record.anilistId).toBe(910001)
    expect(record.malId).toBe(555001)
    expect(record.coverUrl).toContain("anilistcdn")
    expect(record.siteUrl).toBe("https://anilist.co/anime/16498")
  })

  it("writes a factual one-line summary instead of AniList prose", () => {
    expect(record.summary).toBe("TV · 2013 · 25 episodes · Wit Studio, Production I.G · Action, Drama, Fantasy")
    expect(record.summary!.length).toBeLessThanOrEqual(300)
  })

  it("stores the synopsis as markdown with the AniList credit", () => {
    expect(record.bodyMd).toContain("humans were nearly exterminated by titans")
    expect(record.bodyMd).toContain("[AniList](https://anilist.co/anime/16498)")
    // Tags and spoiler markers are gone; the words inside the spoiler stay.
    expect(record.bodyMd).not.toContain("<br>")
    expect(record.bodyMd).not.toContain("~!")
    expect(record.bodyMd).toContain("wipe them out")
  })

  it("puts the facts under the keys the infobox template renders", () => {
    expect(record.facts.format).toBe("TV")
    expect(record.facts.status).toBe("finished")
    expect(record.facts.year).toBe(2013)
    expect(record.facts.episodes).toBe(25)
    expect(record.facts.duration).toBe("24 min")
    expect(record.facts.source).toBe("manga")
    expect(record.facts.studios).toEqual(["Wit Studio", "Production I.G"])
    expect(record.facts.genres).toEqual(["Action", "Drama", "Fantasy", "Mystery"])
    expect(record.facts.average_score).toBe(85)
    expect(record.facts.anilist).toEqual({ kind: "link", href: "https://anilist.co/anime/16498", label: "AniList" })
  })
})

describe("the other types map too", () => {
  it("maps a manga to chapters and volumes, not episodes", () => {
    const record = recordFromMedia("manga", {
      ...MEDIA_NODE,
      id: 910002,
      format: "MANGA",
      episodes: null,
      duration: null,
      chapters: 139,
      volumes: 34,
      studios: { nodes: [] },
    })!
    expect(record.type).toBe("manga")
    expect(record.facts.chapters).toBe(139)
    expect(record.facts.volumes).toBe(34)
    expect(record.facts.episodes).toBeUndefined()
    expect(record.summary).toBe("Manga · 2013 · 139 chapters · 34 volumes · Action, Drama, Fantasy")
  })

  it("maps a character with the series it belongs to", () => {
    const record = recordFromCharacter({
      id: 910003,
      name: { full: "Eren Yeager", native: "エレン・イェーガー", alternative: ["Eren Jaeger"] },
      description: "The main protagonist of Attack on Titan.",
      siteUrl: "https://anilist.co/character/40882",
      media: { nodes: [{ id: 16498, title: { english: "Attack on Titan", romaji: "Shingeki no Kyojin" } }] },
    })!
    expect(record.type).toBe("character")
    expect(record.aliases).toEqual(["Eren Jaeger"])
    expect(record.facts.series).toBe("Attack on Titan")
    expect(record.summary).toBe("Character · Attack on Titan")
    expect(record.bodyMd).toContain("main protagonist")
  })

  it("maps a staff member with roles, birth year and hometown", () => {
    const record = recordFromStaff({
      id: 910004,
      name: { full: "Kenjirou Tsuda" },
      primaryOccupations: ["Voice Actor", "Actor"],
      dateOfBirth: { year: 1971 },
      homeTown: "Sakai, Osaka Prefecture, Japan",
      siteUrl: "https://anilist.co/staff/95591",
    })!
    expect(record.type).toBe("person")
    expect(record.facts.role).toBe("Voice Actor, Actor")
    expect(record.facts.born).toBe(1971)
    expect(record.summary).toContain("born 1971")
  })

  it("splits an animation studio from a licensor", () => {
    const studio = recordFromStudio({
      id: 910005,
      name: "Wit Studio",
      isAnimationStudio: true,
      media: { nodes: [{ id: 1, title: { english: "Attack on Titan" } }, { id: 2, title: { english: "Vinland Saga" } }] },
    })!
    expect(studio.type).toBe("studio")
    expect(studio.summary).toBe("Animation studio · Attack on Titan, Vinland Saga")
    expect(studio.facts.notable_works).toEqual(["Attack on Titan", "Vinland Saga"])

    const company = recordFromStudio({ id: 910006, name: "Kodansha", isAnimationStudio: false })!
    expect(company.type).toBe("company")
    expect(company.summary).toBe("Production company or licensor")
  })

  it("makes a topic out of a genre", () => {
    const record = recordFromGenre("Isekai")!
    expect(record.type).toBe("topic")
    expect(record.summary).toBe("Anime and manga in the Isekai genre.")
    expect(record.anilistId).toBeNull()
  })

  it("makes an event out of the curated seed", () => {
    const record = recordFromEvent(EVENT_SEED[0])
    expect(record.type).toBe("event")
    expect(record.facts.location).toBeTruthy()
    expect(record.facts.date_range).toBeTruthy()
    expect(record.facts.link).toMatchObject({ kind: "link" })
  })
})

describe("cleanSynopsis", () => {
  it("keeps paragraphs and drops markup", () => {
    const cleaned = cleanSynopsis("One.<br><br>Two.<br>Three.")!
    expect(cleaned).toBe("One.\n\nTwo.\nThree.")
  })

  it("returns null for nothing", () => {
    expect(cleanSynopsis(null)).toBeNull()
    expect(cleanSynopsis("   ")).toBeNull()
    expect(cleanSynopsis("<br>")).toBeNull()
  })
})

/* ------------------------------------------------------------------ *
 * Writing, against the local Postgres
 * ------------------------------------------------------------------ */

function recordFor(overrides: Partial<SyncRecord> = {}): SyncRecord {
  return {
    type: "anime",
    anilistId: 910100,
    malId: 660100,
    name: `Sync Test ${suffix}`,
    nativeName: null,
    aliases: [`Sync Alias ${suffix}`],
    summary: "TV · 2013 · 25 episodes",
    bodyMd: "A synopsis.\n\n---\n\n_Synopsis from [AniList](https://anilist.co/anime/910100)._",
    facts: { format: "TV", year: 2013, genres: ["Action"] },
    coverUrl: null,
    siteUrl: "https://anilist.co/anime/910100",
    ...overrides,
  }
}

describe("short titles", () => {
  it("makes the part before the colon an alias, unless it is a release marker", () => {
    const series = recordFromMedia("anime", {
      id: 101922,
      title: { english: "Demon Slayer: Kimetsu no Yaiba", romaji: "Kimetsu no Yaiba" },
      format: "TV",
      seasonYear: 2019,
    })
    expect(series?.aliases).toContain("Demon Slayer")

    // The movie must not start answering to the series' name.
    const movie = recordFromMedia("anime", {
      id: 104578,
      title: { english: "Attack on Titan: The Movie", romaji: "Shingeki no Kyojin Movie" },
      format: "MOVIE",
    })
    expect(movie?.aliases).not.toContain("Attack on Titan")
  })
})

describe("covers", () => {
  it("takes the portrait for a character and a person, and none for a studio", () => {
    const character = recordFromCharacter({
      id: 127691,
      name: { full: "Satoru Gojou" },
      image: { large: "https://s4.anilist.co/character/127691.png" },
    })
    expect(character?.coverUrl).toBe("https://s4.anilist.co/character/127691.png")

    const staff = recordFromStaff({
      id: 95591,
      name: { full: "Kenjirou Tsuda" },
      image: { large: "https://s4.anilist.co/staff/95591.jpg" },
    })
    expect(staff?.coverUrl).toBe("https://s4.anilist.co/staff/95591.jpg")

    // AniList carries no studio image. Remaining-count logic depends on this
    // staying null, so it is asserted rather than assumed.
    const studio = recordFromStudio({ id: 2, name: "Kyoto Animation", isAnimationStudio: true })
    expect(studio?.coverUrl).toBeNull()
  })
})

describe("writing a record", () => {
  beforeAll(async () => {
    await sql`DELETE FROM entities WHERE anilist_id = 910100`
  })

  afterAll(async () => {
    for (const id of createdIds) {
      await sql`DELETE FROM entity_mentions WHERE entity_id = ${id}`
      await sql`DELETE FROM entities WHERE id = ${id}`
    }
    await sql`DELETE FROM entities WHERE anilist_id IN (910100, 910101, 910102)`
  })

  it("inserts every column, then refreshes without duplicating", async () => {
    const first = await upsertAniListRecord(recordFor())
    expect(first.outcome).toBe("inserted")

    const rows = (await sql`
      SELECT id, name, summary, body_md, mal_id, facts, image_url
        FROM entities WHERE anilist_id = 910100
    `) as { id: number; name: string; summary: string | null; body_md: string | null; mal_id: number; facts: Record<string, unknown> }[]
    createdIds.push(Number(rows[0].id))
    expect(rows[0].summary).toBe("TV · 2013 · 25 episodes")
    expect(rows[0].body_md).toContain("Synopsis from")
    expect(rows[0].mal_id).toBe(660100)
    expect(rows[0].facts.year).toBe(2013)

    const second = await upsertAniListRecord(recordFor({ summary: "A different summary", facts: { status: "finished" } }))
    expect(second.outcome).toBe("updated")
    const after = (await sql`
      SELECT id, summary, facts FROM entities WHERE anilist_id = 910100
    `) as { id: number; summary: string; facts: Record<string, unknown> }[]
    expect(after).toHaveLength(1)
    // A summary already there is never overwritten by a later sweep.
    expect(after[0].summary).toBe("TV · 2013 · 25 episodes")
    // Facts merge key by key, so the new status lands and the old keys stay.
    expect(after[0].facts.status).toBe("finished")
    expect(after[0].facts.year).toBe(2013)
  })

  it("moves a studio to company instead of creating a twin", async () => {
    await sql`DELETE FROM entities WHERE anilist_id = 910101`
    await upsertAniListRecord(recordFor({ type: "studio", anilistId: 910101, name: `Studio ${suffix}`, facts: {} }))
    const before = (await sql`SELECT id, type FROM entities WHERE anilist_id = 910101`) as { id: number; type: string }[]
    expect(before[0].type).toBe("studio")

    await upsertAniListRecord(recordFor({ type: "company", anilistId: 910101, name: `Studio ${suffix}`, facts: {} }))
    const after = (await sql`SELECT id, type FROM entities WHERE anilist_id = 910101`) as { id: number; type: string }[]
    expect(after).toHaveLength(1)
    expect(after[0].type).toBe("company")
    expect(Number(after[0].id)).toBe(Number(before[0].id))
  })
})

describe("refresh fills a row that is already there", () => {
  it("re-fetches by AniList id and fills the empty columns", async () => {
    await sql`DELETE FROM entities WHERE anilist_id = 910102`
    const empty = (await sql`
      INSERT INTO entities (type, slug, name, aliases, facts, anilist_id, status, created_by_type, created_by)
      VALUES ('anime', ${`refresh-test-${suffix}`}, ${`Refresh Test ${suffix}`}, '{}', '{}'::jsonb, 910102, 'active', 'admin', 'anilist-sync')
      RETURNING id
    `) as { id: number }[]
    createdIds.push(Number(empty[0].id))

    const result = await refreshEntities({
      limit: 200,
      covers: 0,
      deps: {
        transport: transportFor({
          data: { Page: { media: [{ ...MEDIA_NODE, id: 910102, title: { romaji: "Refresh", english: `Refresh Test ${suffix}`, native: null } }] } },
        }),
      },
    })
    expect(result.ok).toBe(true)
    expect(result.refreshed).toBeGreaterThan(0)

    const rows = (await sql`
      SELECT summary, body_md, mal_id, facts FROM entities WHERE anilist_id = 910102
    `) as { summary: string | null; body_md: string | null; mal_id: number; facts: Record<string, unknown> }[]
    expect(rows[0].summary).toContain("2013")
    expect(rows[0].body_md).toContain("Synopsis from [AniList]")
    expect(rows[0].mal_id).toBe(555001)
    expect(rows[0].facts.episodes).toBe(25)
  })
})

describe("the sweep", () => {
  it("reports a failed page as a failure, never as zero records", async () => {
    const result = await syncAniList({
      kinds: ["anime"],
      pages: 1,
      dry: true,
      deps: { transport: transportFor({ errors: [{ message: "Invalid query" }] }) },
    })
    expect(result.ok).toBe(false)
    expect(result.error).toContain("anilist_anime_page")
  })

  it("counts what it would import without writing", async () => {
    const before = (await sql`SELECT count(*)::int AS n FROM entities WHERE anilist_id = 910001`) as { n: number }[]
    const result = await syncAniList({
      kinds: ["anime"],
      pages: 1,
      dry: true,
      deps: { transport: transportFor({ data: { Page: { media: [MEDIA_NODE] } } }) },
    })
    expect(result.ok).toBe(true)
    expect(result.counts[0]).toMatchObject({ kind: "anime", fetched: 1, inserted: 0, updated: 0 })
    const after = (await sql`SELECT count(*)::int AS n FROM entities WHERE anilist_id = 910001`) as { n: number }[]
    expect(after[0].n).toBe(before[0].n)
  })
})
