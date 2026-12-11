import { describe, expect, it } from "vitest"
import { buildShareHref, buildTextFragment } from "./text-fragment"

describe("buildTextFragment", () => {
  it("refuses a selection too short to identify anything", () => {
    expect(buildTextFragment({ text: "a" })).toBe("")
    expect(buildTextFragment({ text: "  " })).toBe("")
  })

  it("encodes a single word", () => {
    expect(buildTextFragment({ text: "Naruto" })).toBe("text=Naruto")
  })

  it("uses start,end for a longer selection so the whole span matches", () => {
    const fragment = buildTextFragment({ text: "the reputation problem is old and tired" })
    expect(fragment).toBe(
      "text=the%20reputation%20problem%20is%20old%20and%20tired,old%20and%20tired",
    )
  })

  it("adds prefix and suffix so a repeated phrase lands on the right one", () => {
    const fragment = buildTextFragment({
      text: "Naruto",
      prefix: "the first chapter of",
      suffix: "changed everything",
    })
    // The spec form is text=[prefix-,]start[,end][,-suffix]
    expect(fragment).toBe("text=the%20first%20chapter%20of-Naruto-changed%20everything")
  })

  it("collapses newlines and repeated spaces", () => {
    expect(buildTextFragment({ text: "  two\n\n  words " })).toBe("text=two%20words")
  })

  it("caps a very long selection", () => {
    const long = Array.from({ length: 200 }, (_, i) => `word${i}`).join(" ")
    const fragment = buildTextFragment({ text: long })
    expect(fragment.length).toBeLessThan(300)
  })

  it("encodes punctuation that would otherwise break the fragment", () => {
    expect(buildTextFragment({ text: "a & b - c" })).toContain("%26")
  })
})

describe("buildShareHref", () => {
  it("returns the plain url when there is nothing worth linking", () => {
    expect(buildShareHref("https://x.test/blog/a", { text: "a" })).toBe("https://x.test/blog/a")
  })

  it("appends the fragment after a hash", () => {
    expect(buildShareHref("https://x.test/blog/a", { text: "two words" })).toBe(
      "https://x.test/blog/a#:~:text=two%20words",
    )
  })
})
