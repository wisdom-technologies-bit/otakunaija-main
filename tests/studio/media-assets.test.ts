import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { listMediaAssets, recordMediaAsset, setMediaAssetText } from "@/lib/studio/media-assets"
import { sql } from "@/lib/db"

/**
 * The media library against a real Postgres (scripts/dev-db/).
 *
 * The important behaviour is the degradation: before docs/sql/studio-52.sql is
 * run the table is missing, and an upload must still succeed. That is tested by
 * hiding the table from the same connection rather than by mocking the driver.
 */
const publicId = `studio-test/${Date.now()}-${Math.random().toString(36).slice(2, 8)}`

describe("media library", () => {
  it("records an upload and reads it back newest first", async () => {
    const saved = await recordMediaAsset(
      { publicId, url: `https://res.cloudinary.com/demo/image/upload/${publicId}.jpg`, kind: "inline", width: 1200, height: 800, bytes: 90_000 },
      { role: "contributor", contributorId: 1 },
    )
    expect(saved?.publicId).toBe(publicId)
    expect(saved?.contributorId).toBe(1)

    const rows = await listMediaAssets({ limit: 5 })
    expect(rows?.[0]?.publicId).toBe(publicId)
  })

  it("is idempotent per public id, so a retried upload does not duplicate", async () => {
    const again = await recordMediaAsset(
      { publicId, url: `https://res.cloudinary.com/demo/image/upload/${publicId}.jpg`, kind: "inline" },
      { role: "contributor", contributorId: 1 },
    )
    const rows = await sql`SELECT count(*)::int AS n FROM studio_media_assets WHERE public_id = ${publicId}` as { n: number }[]
    expect(rows[0].n).toBe(1)
    expect(again?.publicId).toBe(publicId)
  })

  it("keeps alt text and credit on the asset for the next use", async () => {
    const rows = await sql`SELECT id FROM studio_media_assets WHERE public_id = ${publicId}` as { id: number }[]
    expect(await setMediaAssetText(rows[0].id, { alt: "A poster", credit: "Studio" })).toBe(true)
    const after = await listMediaAssets({ limit: 200 })
    const row = after?.find((asset) => asset.publicId === publicId)
    expect(row?.alt).toBe("A poster")
    expect(row?.credit).toBe("Studio")
  })

  describe("before the SQL is run", () => {
    beforeAll(async () => {
      await sql`ALTER TABLE studio_media_assets RENAME TO studio_media_assets_hidden`
    })
    afterAll(async () => {
      await sql`ALTER TABLE studio_media_assets_hidden RENAME TO studio_media_assets`
    })

    it("returns null instead of throwing, so an upload still succeeds", async () => {
      await expect(
        recordMediaAsset({ publicId: "missing/table", url: "https://example.com/a.jpg", kind: "inline" }, null),
      ).resolves.toBeNull()
      await expect(listMediaAssets()).resolves.toBeNull()
      await expect(setMediaAssetText(1, { alt: "x" })).resolves.toBe(false)
    })
  })
})
