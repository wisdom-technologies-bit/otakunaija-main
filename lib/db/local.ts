/**
 * Local Postgres fallback for the Neon serverless driver.
 *
 * WHY THIS EXISTS
 * `@neondatabase/serverless` talks to Neon over HTTP (it turns the connection
 * string into `https://<host>/sql`). That works in production but cannot reach a
 * plain PostgreSQL server, so `next dev` / `next start` / `next build` against a
 * local database (scripts/dev-db, Part D of the writing-studio brief) would fail
 * with `Failed to parse URL from https://api.0.0.1/sql`.
 *
 * This module implements the *same* tagged-template surface the app uses:
 *   - `sql\`...\`` returns a thenable that ALSO carries its compiled text and
 *     parameters, which is how Neon supports nested fragments such as
 *     `sql\`... ${sql.join([sql\`${1}\`], sql\`, \`)} ...\``.
 *   - `sql.join(fragments, separator)`.
 * It is only selected when DATABASE_URL points at a loopback host. Production
 * keeps the untouched Neon HTTP path.
 *
 * Anything the app uses that is NOT implemented here throws loudly instead of
 * silently returning the wrong shape.
 */
import { Pool, type QueryResultRow } from "pg"

const FRAGMENT = "__localSqlFragment"

type FragmentLike = {
  readonly [FRAGMENT]: true
  readonly text: string
  readonly values: readonly unknown[]
}

function isFragment(value: unknown): value is FragmentLike {
  return (
    typeof value === "object" &&
    value !== null &&
    (value as Record<string, unknown>)[FRAGMENT] === true
  )
}

/** Shifts a fragment's `$1..$n` placeholders so it can be embedded at `offset`. */
function shift(fragment: FragmentLike, offset: number): { text: string; values: unknown[] } {
  const text = fragment.text.replace(/\$(\d+)/g, (_match, digits: string) => `$${Number(digits) + offset}`)
  return { text, values: [...fragment.values] }
}

type Compiled = { text: string; values: unknown[] }

/** Compiles a template into `$1..$n` placeholders, splicing nested fragments inline. */
function compile(strings: readonly string[], values: readonly unknown[]): Compiled {
  let text = ""
  const params: unknown[] = []
  for (let i = 0; i < strings.length; i += 1) {
    text += strings[i]
    if (i >= values.length) continue
    const value = values[i]
    if (isFragment(value)) {
      const embedded = shift(value, params.length)
      text += embedded.text
      params.push(...embedded.values)
    } else {
      params.push(value)
      text += `$${params.length}`
    }
  }
  return { text, values: params }
}

/**
 * A compiled statement. Awaiting it runs it; interpolating it into another
 * template inlines its SQL instead, exactly like Neon's query objects.
 */
export class LocalQuery implements PromiseLike<QueryResultRow[]> {
  readonly [FRAGMENT] = true as const
  readonly text: string
  readonly values: readonly unknown[]

  constructor(
    text: string,
    values: readonly unknown[],
    private readonly pool: Pool,
  ) {
    this.text = text
    this.values = values
  }

  private execute(): Promise<QueryResultRow[]> {
    return this.pool.query(this.text, [...this.values] as unknown[]).then((result) => result.rows)
  }

  then<TResult1 = QueryResultRow[], TResult2 = never>(
    onfulfilled?: ((value: QueryResultRow[]) => TResult1 | PromiseLike<TResult1>) | null,
    onrejected?: ((reason: unknown) => TResult2 | PromiseLike<TResult2>) | null,
  ): Promise<TResult1 | TResult2> {
    return this.execute().then(onfulfilled, onrejected)
  }

  catch<TResult = never>(
    onrejected?: ((reason: unknown) => TResult | PromiseLike<TResult>) | null,
  ): Promise<QueryResultRow[] | TResult> {
    return this.execute().catch(onrejected)
  }

  finally(onfinally?: (() => void) | null): Promise<QueryResultRow[]> {
    return this.execute().finally(onfinally ?? undefined)
  }
}

export type LocalSqlClient = {
  (strings: TemplateStringsArray, ...values: unknown[]): LocalQuery
  join: (fragments: FragmentLike[], separator: FragmentLike | string) => LocalQuery
  end: () => Promise<void>
}

export function createLocalSql(connectionString: string): LocalSqlClient {
  const pool = new Pool({ connectionString, max: 10 })

  const run = (strings: TemplateStringsArray, ...values: unknown[]): LocalQuery => {
    const { text, values: params } = compile(strings, values)
    return new LocalQuery(text, params, pool)
  }

  const client = run as LocalSqlClient

  client.join = (fragments, separator) => {
    const separatorText = typeof separator === "string" ? separator : separator.text
    let text = ""
    const values: unknown[] = []
    fragments.forEach((fragment, index) => {
      if (index > 0) text += separatorText
      const embedded = shift(fragment, values.length)
      text += embedded.text
      values.push(...embedded.values)
    })
    return new LocalQuery(text, values, pool)
  }

  client.end = () => pool.end()

  return client
}

export function createLocalPool(connectionString: string): Pool {
  return new Pool({ connectionString, max: 10 })
}
