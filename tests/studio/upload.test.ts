import { beforeEach, describe, expect, it, vi } from "vitest"

/**
 * Upload authorization and limits.
 *
 * These run the real acceptance function the routes call. The routes themselves
 * only resolve the session, which tests/contributors/authorization.test.ts
 * checks structurally; everything that decides what is stored lives in
 * lib/studio/upload-service.ts and is exercised here.
 */

const uploadImageBuffer = vi.fn()
const isCloudinaryConfigured = vi.fn(() => true)

vi.mock("@/lib/cloudinary", () => ({
  uploadImageBuffer: (...args: unknown[]) => uploadImageBuffer(...args),
  isCloudinaryConfigured: () => isCloudinaryConfigured(),
}))

import { acceptImageUpload, uploadFolder } from "@/lib/studio/upload-service"

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d])
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01])
const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.from([0x1a, 0, 0, 0]), Buffer.from("WEBPVP8 ")])

function imageForm(bytes: Buffer, name = "photo.png", type = "image/png", kind = "inline"): FormData {
  const form = new FormData()
  form.set("file", new File([bytes], name, { type }))
  form.set("kind", kind)
  return form
}

const contributorA = { role: "contributor" as const, contributorId: 7 }
const contributorB = { role: "contributor" as const, contributorId: 8 }
const admin = { role: "admin" as const, email: "editor@otakunaija.name.ng" }

beforeEach(() => {
  uploadImageBuffer.mockReset()
  isCloudinaryConfigured.mockReturnValue(true)
  uploadImageBuffer.mockImplementation(async (_buffer: Buffer, folder: string) => ({
    url: `https://res.cloudinary.com/demo/image/upload/${folder}/abc.png`,
    publicId: `${folder}/abc`,
    width: 1200,
    height: 800,
    bytes: 12345,
    format: "png",
  }))
})

describe("upload authorization", () => {
  it("refuses an anonymous request", async () => {
    const result = await acceptImageUpload({ actor: null, formData: imageForm(PNG) })
    expect(result.status).toBe(401)
    expect(uploadImageBuffer).not.toHaveBeenCalled()
  })

  it("refuses when Cloudinary is not configured", async () => {
    isCloudinaryConfigured.mockReturnValue(false)
    const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(PNG) })
    expect(result.status).toBe(503)
  })

  it("puts contributor A's image in contributor A's folder", async () => {
    const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(PNG) })
    expect(result.status).toBe(200)
    expect(uploadImageBuffer.mock.calls[0][1]).toBe("otakunaija/contributors/7/inline")
  })

  it("puts contributor B's image in contributor B's folder", async () => {
    await acceptImageUpload({ actor: contributorB, formData: imageForm(PNG) })
    expect(uploadImageBuffer.mock.calls[0][1]).toBe("otakunaija/contributors/8/inline")
  })

  it("ignores a contributorId sent in the body (no IDOR into another folder)", async () => {
    const form = imageForm(PNG)
    form.set("contributorId", "999")
    form.set("folder", "otakunaija/contributors/999/inline")
    await acceptImageUpload({ actor: contributorA, formData: form })
    expect(uploadImageBuffer.mock.calls[0][1]).toBe("otakunaija/contributors/7/inline")
  })

  it("puts an admin image in the admin folder, not a contributor folder", async () => {
    await acceptImageUpload({ actor: admin, formData: imageForm(PNG, "a.png", "image/png", "cover"), kind: "cover" })
    expect(uploadImageBuffer.mock.calls[0][1]).toBe("otakunaija/admin/cover")
  })

  it("derives the folder from the actor and the kind only", () => {
    expect(uploadFolder(contributorA, "avatar")).toBe("otakunaija/contributors/7/avatar")
    expect(uploadFolder(admin, "inline")).toBe("otakunaija/admin/inline")
  })
})

describe("upload limits", () => {
  it("rejects a file over the per-kind size ceiling", async () => {
    const huge = Buffer.concat([PNG, Buffer.alloc(6 * 1024 * 1024)])
    const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(huge) })
    expect(result.status).toBe(413)
    expect(uploadImageBuffer).not.toHaveBeenCalled()
  })

  it("rejects an empty file", async () => {
    const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(Buffer.alloc(0)) })
    expect(result.status).toBe(413)
  })

  it("rejects a fake extension: text bytes named .jpg", async () => {
    const fake = Buffer.from("<svg onload=alert(1)></svg>", "utf8")
    const result = await acceptImageUpload({
      actor: contributorA,
      formData: imageForm(fake, "cat.jpg", "image/jpeg"),
    })
    expect(result.status).toBe(415)
    expect(uploadImageBuffer).not.toHaveBeenCalled()
  })

  it("rejects an SVG even with a correct-looking content type", async () => {
    const svg = Buffer.from('<?xml version="1.0"?><svg xmlns="http://www.w3.org/2000/svg"></svg>')
    const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(svg, "a.svg", "image/svg+xml") })
    expect(result.status).toBe(415)
  })

  it("accepts real PNG, JPEG and WebP bytes", async () => {
    for (const [bytes, name, type] of [
      [PNG, "a.png", "image/png"],
      [JPEG, "a.jpg", "image/jpeg"],
      [WEBP, "a.webp", "image/webp"],
    ] as const) {
      const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(bytes, name, type) })
      expect(result.status).toBe(200)
    }
  })

  it("rejects a request with no file", async () => {
    const form = new FormData()
    form.set("kind", "inline")
    const result = await acceptImageUpload({ actor: contributorA, formData: form })
    expect(result.status).toBe(400)
  })

  it("returns the metadata the editor needs for zero layout shift", async () => {
    const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(PNG) })
    expect(result.status).toBe(200)
    if (result.status === 200 && result.body.ok) {
      expect(result.body.asset).toMatchObject({ width: 1200, height: 800, format: "png", kind: "inline" })
      expect(result.body.asset.publicId).toContain("otakunaija/contributors/7/inline")
      expect(result.body.url).toContain("res.cloudinary.com")
    }
  })

  it("reports a storage failure as 502, never as success", async () => {
    uploadImageBuffer.mockRejectedValueOnce(new Error("cloudinary down"))
    const result = await acceptImageUpload({ actor: contributorA, formData: imageForm(PNG) })
    expect(result.status).toBe(502)
    if (result.status === 502 || !result.body.ok) expect(result.body.ok).toBe(false)
  })
})
