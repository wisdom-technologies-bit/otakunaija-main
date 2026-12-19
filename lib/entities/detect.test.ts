import { describe, expect, it } from "vitest"
import { detectMentions } from "./detect"

const SAKAMOTO = { id: 1, terms: ["Sakamoto Days"] }
const TMS = { id: 2, terms: ["TMS Entertainment"] }
const SHORT = { id: 3, terms: ["It"] }

describe("detectMentions", () => {
  it("counts every mention and remembers where the first one is", () => {
    const text = "Sakamoto Days returns. Fans of Sakamoto Days are happy."
    expect(detectMentions(text, [SAKAMOTO])).toEqual([{ entityId: 1, count: 2, firstPosition: 0 }])
  })

  it("finds several entities in one pass, ordered by first position", () => {
    const text = "TMS Entertainment animates Sakamoto Days this season."
    expect(detectMentions(text, [SAKAMOTO, TMS])).toEqual([
      { entityId: 2, count: 1, firstPosition: 0 },
      { entityId: 1, count: 1, firstPosition: 27 },
    ])
  })

  it("does not match half a word", () => {
    expect(detectMentions("Sakamoto Daysish behaviour", [SAKAMOTO])).toEqual([])
  })

  it("ignores names shorter than four characters", () => {
    expect(detectMentions("It is here. It returns.", [SHORT])).toEqual([])
  })

  it("returns nothing without text or entities", () => {
    expect(detectMentions("", [SAKAMOTO])).toEqual([])
    expect(detectMentions("Sakamoto Days", [])).toEqual([])
  })
})
