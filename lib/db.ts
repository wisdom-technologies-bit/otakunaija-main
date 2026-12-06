import { neon, type NeonQueryFunction } from "@neondatabase/serverless"
import { createLocalSql, type LocalSqlClient } from "@/lib/db/local"

let _sql: NeonQueryFunction<false, false> | null = null
let _local: LocalSqlClient | null = null

/** Loopback hosts mean "local Postgres" (scripts/dev-db), never production Neon. */
export function isLocalDatabaseUrl(url: string | undefined): boolean {
  if (!url) return false
  try {
    const host = new URL(url).hostname
    return host === "127.0.0.1" || host === "localhost" || host === "::1" || host === "[::1]"
  } catch {
    return false
  }
}

function getSql(): NeonQueryFunction<false, false> | LocalSqlClient {
  if (_local) return _local
  if (_sql) return _sql
  const url = process.env.DATABASE_URL
  if (!url) {
    throw new Error(
      "DATABASE_URL environment variable is not set. Add it in Project Settings → Environment Variables.",
    )
  }
  if (isLocalDatabaseUrl(url)) {
    _local = createLocalSql(url)
    return _local
  }
  _sql = neon(url)
  return _sql
}

// Proxy that defers initialization until the tagged template is actually called.
// Allows top-level `import { sql } from "@/lib/db"` without crashing at module load.
export const sql = new Proxy(function () {} as unknown as NeonQueryFunction<false, false>, {
  apply(_target, _thisArg, args: [TemplateStringsArray, ...unknown[]]) {
    const fn = getSql() as unknown as (...a: unknown[]) => unknown
    return fn(...args)
  },
  get(target, property, receiver) {
    if (property === "join" || property === "fragment") {
      // sql.join(...) is evaluated before the outer tagged template runs, so the
      // driver has to be initialised here, not only in the apply trap.
      const client = getSql()
      if (_local) return _local[property as "join"]
      return Reflect.get(client as object, property, receiver)
    }
    return Reflect.get(target, property, receiver)
  },
}) as NeonQueryFunction<false, false>
