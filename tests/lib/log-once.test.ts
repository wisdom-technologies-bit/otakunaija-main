import { beforeEach, describe, expect, it, vi } from "vitest"
import { logOnce, resetLogOnce } from "@/lib/log-once"

/**
 * The one place background failures are reported.
 *
 * The contract that matters: it never throws (it is used inside `.catch`), it
 * logs the first occurrence of each distinct message, and it stays quiet on
 * repeats so a busy page cannot flood the log.
 */
describe("logOnce", () => {
  beforeEach(() => {
    resetLogOnce()
    vi.restoreAllMocks()
  })

  it("logs the first occurrence and drops repeats", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    logOnce("mentions", new Error("boom"))
    logOnce("mentions", new Error("boom"))
    logOnce("mentions", new Error("boom"))
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0][0]).toContain("[mentions] boom")
  })

  it("treats different scopes and messages as different problems", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    logOnce("mentions", new Error("boom"))
    logOnce("push", new Error("boom"))
    logOnce("mentions", new Error("different"))
    expect(spy).toHaveBeenCalledTimes(3)
  })

  it("accepts a non-Error value", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {})
    logOnce("mentions", "a string failure")
    expect(spy).toHaveBeenCalledTimes(1)
    expect(spy.mock.calls[0][0]).toContain("a string failure")
  })

  it("never throws, even when console.error does", () => {
    vi.spyOn(console, "error").mockImplementation(() => {
      throw new Error("console is broken")
    })
    expect(() => logOnce("mentions", new Error("boom"))).not.toThrow()
  })
})
