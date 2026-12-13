/**
 * The speculation-rules exclusions (prompt 54 Part 2.8).
 *
 * A prefetch rule that matches /admin or a search URL is a small privacy and
 * bandwidth bug, so the shape is asserted rather than eyeballed.
 */
import { describe, expect, it } from "vitest"
import { PREFETCH_EXCLUSIONS, speculationRulesJson } from "@/lib/speculation"

type Rule = {
  source: string
  where: { and: { href_matches?: string; not?: { href_matches?: string } }[] }
  eagerness: string
}

function rules(): { prefetch: Rule[]; prerender?: unknown } {
  return JSON.parse(speculationRulesJson())
}

describe("speculation rules", () => {
  it("uses prefetch and never prerender", () => {
    const parsed = rules()
    expect(parsed.prefetch).toHaveLength(1)
    expect(parsed.prerender).toBeUndefined()
  })

  it("matches article links with moderate eagerness", () => {
    const rule = rules().prefetch[0]
    expect(rule.eagerness).toBe("moderate")
    expect(rule.where.and[0]).toEqual({ href_matches: "/blog/*" })
  })

  it("excludes the admin, contributor and API areas", () => {
    const negatives = rules()
      .prefetch[0].where.and.filter((clause) => clause.not)
      .map((clause) => clause.not?.href_matches)
    for (const pattern of PREFETCH_EXCLUSIONS) {
      expect(negatives).toContain(pattern)
    }
    expect(negatives).toContain("/admin/*")
    expect(negatives).toContain("/contributor/*")
    expect(negatives).toContain("/api/*")
  })

  it("excludes anything with a query string", () => {
    const negatives = rules()
      .prefetch[0].where.and.filter((clause) => clause.not)
      .map((clause) => clause.not?.href_matches ?? "")
    expect(negatives.some((pattern) => pattern.includes("\\?"))).toBe(true)
  })

  it("is valid JSON in a script tag (no </script> breakout)", () => {
    expect(speculationRulesJson()).not.toContain("</script")
  })
})
