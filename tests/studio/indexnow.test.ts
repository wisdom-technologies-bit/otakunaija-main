import { afterEach, describe, expect, it, vi } from "vitest"
import { buildIndexNowPayload, indexNowKey, indexNowKeyPath, submitToIndexNow } from "@/lib/studio/indexnow"

describe("IndexNow", () => {
  afterEach(() => {
    delete process.env.INDEXNOW_KEY
    vi.unstubAllGlobals()
  })

  it("is off when the key is unset", () => {
    expect(indexNowKey()).toBeNull()
  })

  it("refuses a key that is too short to be one", () => {
    process.env.INDEXNOW_KEY = "short"
    expect(indexNowKey()).toBeNull()
  })

  it("serves the key at its own path", () => {
    expect(indexNowKeyPath("https://otakunaija.name.ng", "abc123def456")).toBe(
      "https://otakunaija.name.ng/abc123def456.txt",
    )
  })

  it("builds the payload the API expects", () => {
    const payload = buildIndexNowPayload({
      host: "otakunaija.name.ng",
      key: "abc123def456",
      keyLocation: "https://otakunaija.name.ng/abc123def456.txt",
      urls: ["https://otakunaija.name.ng/blog/one"],
    })
    expect(payload.host).toBe("otakunaija.name.ng")
    expect(payload.urlList).toEqual(["https://otakunaija.name.ng/blog/one"])
    expect(Object.keys(payload).sort()).toEqual(["host", "key", "keyLocation", "urlList"])
  })

  it("does nothing, and calls nothing, without a key", async () => {
    const fetchMock = vi.fn()
    vi.stubGlobal("fetch", fetchMock)
    expect(await submitToIndexNow(["https://otakunaija.name.ng/blog/one"])).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it("never throws when the endpoint fails", async () => {
    process.env.INDEXNOW_KEY = "abc123def456"
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")))
    await expect(submitToIndexNow(["https://otakunaija.name.ng/blog/one"])).resolves.toBe(false)
  })
})
