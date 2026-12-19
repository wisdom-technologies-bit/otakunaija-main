import { describe, expect, it } from "vitest"
import { readFileSync, readdirSync, statSync } from "node:fs"
import { join } from "node:path"
import { neon } from "@neondatabase/serverless"

/**
 * The production database driver is not the one the tests run on.
 *
 * `lib/db.ts` picks a local `pg` client when DATABASE_URL is a loopback host
 * and Neon's serverless driver otherwise. The local client implements
 * `sql.join(fragments, separator)`; `@neondatabase/serverless` does not. So a
 * statement built with `sql.join` passes every test and then throws
 * `sql.join is not a function` in production, which is exactly how
 * `entity_mentions` stayed empty while its cron returned 500 and its dry run
 * returned 200: the dry run never reached the write.
 *
 * Two assertions keep that from coming back: the driver really has no `join`,
 * and no module that writes entities or runs a cron reaches for one.
 */

function sourceFiles(dir: string): string[] {
  const out: string[] = []
  for (const entry of readdirSync(dir)) {
    const path = join(dir, entry)
    if (statSync(path).isDirectory()) out.push(...sourceFiles(path))
    else if (/\.(ts|tsx)$/.test(entry)) out.push(path)
  }
  return out
}

describe("statements that must run on the production driver", () => {
  it("the Neon tagged template has no sql.join", () => {
    const sql = neon("postgresql://user:password@example.test/db")
    expect(typeof (sql as unknown as { join?: unknown }).join).toBe("undefined")
    expect(typeof sql.query).toBe("function")
    expect(typeof sql.unsafe).toBe("function")
  })

  it("nothing in the entity pipeline or the crons builds SQL with sql.join", () => {
    const files = [...sourceFiles("lib/entities"), ...sourceFiles("app/api/cron")]
    expect(files.length).toBeGreaterThan(10)
    const offenders = files.filter((file) => /\bsqlf?\.join\s*\(/.test(readFileSync(file, "utf8")))
    expect(offenders).toEqual([])
  })
})
