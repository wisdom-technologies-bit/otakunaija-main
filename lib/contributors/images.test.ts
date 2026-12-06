import { describe, expect, it } from "vitest"
import {
  firstHotlinkedImage,
  isOurImageUrl,
  extractMarkdownImageUrls,
  sniffImage,
  contributorUploadFolder,
} from "./images"

const ENV = {
  CLOUDINARY_CLOUD_NAME: "otakunaija",
  R2_PUBLIC_URL: "https://media.otakunaija.name.ng",
} as unknown as NodeJS.ProcessEnv

const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
const webp = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBP")])
const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')

describe("sniffImage", () => {
  it("recognises jpeg, png and webp by their bytes", () => {
    expect(sniffImage(jpeg)?.mime).toBe("image/jpeg")
    expect(sniffImage(png)?.mime).toBe("image/png")
    expect(sniffImage(webp)?.mime).toBe("image/webp")
  })

  it("refuses svg and anything else", () => {
    expect(sniffImage(svg)).toBeNull()
    expect(sniffImage(Buffer.from("GIF89a"))).toBeNull()
    expect(sniffImage(Buffer.alloc(0))).toBeNull()
  })
})

describe("isOurImageUrl", () => {
  it("accepts our cloudinary cloud and our R2 host", () => {
    expect(isOurImageUrl("https://res.cloudinary.com/otakunaija/image/upload/a.jpg", ENV)).toBe(true)
    expect(isOurImageUrl("https://media.otakunaija.name.ng/a.jpg", ENV)).toBe(true)
  })

  it("rejects another cloudinary account, other hosts, http and data URLs", () => {
    expect(isOurImageUrl("https://res.cloudinary.com/someoneelse/image/upload/a.jpg", ENV)).toBe(false)
    expect(isOurImageUrl("https://evil.example/a.jpg", ENV)).toBe(false)
    expect(isOurImageUrl("http://res.cloudinary.com/otakunaija/a.jpg", ENV)).toBe(false)
    expect(isOurImageUrl("data:image/png;base64,AAAA", ENV)).toBe(false)
    expect(isOurImageUrl(null, ENV)).toBe(false)
  })
})

describe("markdown image extraction", () => {
  const markdown = [
    "Text with an image ![alt text](https://res.cloudinary.com/otakunaija/image/upload/a.jpg)",
    "and a hotlink ![x](https://other.example/b.png \"title\")",
    "and a link [not an image](https://example.com/page)",
  ].join("\n")

  it("finds every image and ignores plain links", () => {
    const urls = extractMarkdownImageUrls(markdown)
    expect(urls).toHaveLength(2)
    expect(urls[1]).toBe("https://other.example/b.png")
  })

  it("returns the first hotlinked image", () => {
    expect(firstHotlinkedImage(markdown, ENV)).toBe("https://other.example/b.png")
    expect(firstHotlinkedImage("![x](https://res.cloudinary.com/otakunaija/a.jpg)", ENV)).toBeNull()
  })
})

describe("contributorUploadFolder", () => {
  it("keeps each contributor's uploads together", () => {
    expect(contributorUploadFolder(12, "cover")).toBe("otakunaija/contributors/12/cover")
  })
})
