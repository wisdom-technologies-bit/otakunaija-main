# Local development database harness

Part D of the writing-studio brief: the previous run could not take screenshots
because there was no database in the sandbox. This directory fixes that with a
real PostgreSQL, so `next dev`, `next build`, `next start` and Playwright all run
against real data.

**Nothing here is used by a production build.** The scripts are plain shell + SQL,
there is no dependency on this directory from `app/`, `components/` or `lib/`, and
no secret is stored here.

## What is in here

| File | Purpose |
| --- | --- |
| `base-schema.sql` | The tables that predate `docs/sql/` in production (`posts`, `series`, `episodes`, comments, polls, subscribers, …). Shape mirrors `lib/db/schema.ts` and every `SELECT *` consumer. |
| `seed.sql` | Two published markdown posts (the reader-page baseline), one contributor with a draft, 45 days of qualified-view rows. Idempotent. |
| `setup.sh` | Creates the database, applies `base-schema.sql`, then every `docs/sql/*.sql` file in run order, then `seed.sql`. |
| `run-app.sh` | Starts `next start` (or `next dev`) with the local `DATABASE_URL`. |
| `compare-old-post.mjs` | Fetches a markdown post and compares the rendered article body with the pre-change baseline in `tests/baseline/`. |

## How the app reaches a local Postgres

`lib/db.ts` uses `@neondatabase/serverless`, which speaks HTTP to Neon and cannot
reach a plain Postgres. `lib/db/local.ts` implements the same tagged-template
surface (`sql\`…\``, nested fragments, `sql.join`) on top of `pg`, and is selected
**only** when `DATABASE_URL` points at a loopback host (`127.0.0.1`, `localhost`,
`::1`). Production keeps the untouched Neon path.

## Usage

```bash
# 1. start PostgreSQL (Debian: pg_ctlcluster 15 main start)
# 2. create the database and load the schema
DATABASE_URL="postgres://otaku:otaku@127.0.0.1:5432/otakunaija" ./scripts/dev-db/setup.sh
# 3. build and start
pnpm build && DATABASE_URL="postgres://otaku:otaku@127.0.0.1:5432/otakunaija" ./scripts/dev-db/run-app.sh
```

`SESSION_SECRET` and `CRON_SECRET` are required by the app at import time. Use
`.env.local` (gitignored) with any local-only values.
