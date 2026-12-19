# Entity pipeline and the cron jobs it needs

How OtakuNaija turns article text into linked names, topic pages and related
articles, and what has to run for it to stay current.

## The pieces

| Piece | Code | What it does |
| --- | --- | --- |
| Entity tables | `docs/sql/entities-53.sql` | `entities`, `entity_mentions`, the AniList cache. Run once if it is not already there. |
| Sweep cursor | `docs/sql/entities-53b-sync-state.sql` | `entity_sync_state`: where the next sweep of each kind starts. Optional; without it every sweep starts at page 1. |
| AniList client | `lib/entities/anilist.ts` | Search for the studio and admin screens, plus `fetchAniList` for the bulk jobs. POST (AniList refuses GET), shared throttle, shared safe fetcher. |
| AniList import | `lib/entities/anilist-sync.ts` | The sweep, the refresh and the series link. Maps a full AniList record onto every column. |
| Events | `lib/entities/events-seed.ts` | The conventions, hand-checked. No API carries them. |
| Mention detection | `lib/entities/detect.ts` | One Aho-Corasick pass over the article text. Counts occurrences, records the first position. |
| Mentions at publish | `lib/news/publish.ts` | After a news post is inserted, writes `entity_mentions`. Best effort: never fails a publish. |
| Mentions backfill | `app/api/cron/entity-mentions` | Same detection over older posts that have no mention rows yet. |
| Inline links | `lib/entities/autolink.ts` | First mention of each entity in the body becomes a link to `/topics/[type]/[slug]`. |
| Related articles | `lib/related.ts` | Shared tags first, then category, then recency. |
| Similar articles | `lib/related.ts` + `lib/blog/embeddings.ts` | pgvector cosine when the extension is installed, Postgres full-text otherwise. |
| Embeddings backfill | `app/api/cron/post-embeddings` | Fills `posts.embedding` for older articles. |

## Entity types

All eight are supported, and each has a source:

| Type | Source |
| --- | --- |
| `anime`, `manga` | AniList media, popularity order. |
| `character` | AniList characters, favourites order, with the series they belong to. |
| `person` | AniList staff, favourites order, with roles and birth year. |
| `studio` | AniList studios where `isAnimationStudio` is true. |
| `company` | AniList studios where `isAnimationStudio` is false (licensors, publishers). |
| `topic` | AniList's genre list, one topic per genre. |
| `event` | `lib/entities/events-seed.ts`. Everything else is added in `/admin/entities`. |

## What a record carries

The sync fills every column the table has, not just name and year:

- `summary` is generated from facts, in the site's one-line style:
  `TV · 2013 · 25 episodes · WIT STUDIO · Action, Drama, Fantasy`. It is never
  AniList's prose, and it is never overwritten once written.
- `body_md` is AniList's synopsis as markdown plus the attribution line
  (`_Synopsis from [AniList](…)…_`), which the reader page renders.
- `image_url` / `image_public_id` / `image_alt` / `image_credit` come from the
  cover, re-uploaded to Cloudinary (never hotlinked) and credited "AniList".
  Uploads are budgeted per run; whatever is skipped is picked up next run.
- `mal_id` from AniList's `idMal`, and `facts` under the keys the infobox
  template renders (`format`, `episodes`, `status`, `year`, `studios`, `source`,
  `genres`, `chapters`, `volumes`, `role`, `born`, `series`, `notable_works`,
  `date_range`, `location`, `link`) plus `average_score` and an `anilist` link.

Three rules protect editorial work: `summary` and `body_md` are only filled when
empty, `facts` are merged key by key, and an existing `image_url` is never
replaced.

## SQL to run in the Neon editor

1. `docs/sql/entities-53.sql` (only if the entity tables are missing).
2. `docs/sql/entities-53b-sync-state.sql` (the sweep cursor; optional).
3. `docs/sql/similar-embeddings.sql` (adds the `vector` extension, the
   `posts.embedding` column and the cosine index).

All are idempotent. Nothing in the app breaks before they run: the entity reads
are feature-detected, the cursor falls back to page 1, and the similar-articles
section falls back to full-text.

## Cron setup

Every route below takes `Authorization: Bearer $CRON_SECRET` and answers 401
without it. Schedule them with whatever your host offers (Enzonic cron, a GitHub
Action, cron-job.org, or a VPS crontab) by calling the URL with curl.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" \
  "https://otakunaija.name.ng/api/cron/news"
```

| Route | Suggested schedule | Notes |
| --- | --- | --- |
| `/api/cron/news` | every 30 minutes | Existing pipeline. Also writes entity mentions for each new post. |
| `/api/cron/entities-sync?pages=2` | once a day | Sweep. 50 records per page, 800ms apart. The cursor carries on where the last run stopped, so the table keeps growing instead of re-reading page 1. |
| `/api/cron/entities-sync?mode=refresh&limit=100` | once a day, or every 15 minutes until `remaining.entities` stops falling | Re-fetches the rows already in the table by AniList id and fills in every column. This is what fills a table imported before the sync asked for the full record. |
| `/api/cron/entities-sync?mode=link` | after a refresh | Points anime entities at the matching `series` row (exact `anilist_id`, then a unique normalised title). |
| `/api/cron/entity-mentions?limit=100` | every 15 minutes until `wrapped` comes back true | Then remove the schedule. One-off catch-up for articles published before mentions existed. |
| `/api/cron/post-embeddings?limit=50` | every 15 minutes until `remaining` is 0 | Then remove the schedule, or leave it weekly as a safety net. |

Order for a first run on a fresh database: sync entities first (so the matcher
has names), then mentions, then embeddings.

`dry=1` on every route reports counts without writing. `covers=N` caps how many
covers a run uploads (0 to 40); `kinds=anime,manga,…` narrows a sweep;
`start_page=N` ignores the sweep cursor; `after=<post id>` and `restart=1` move
the mentions cursor.

Both backfills walk forward through a cursor in `entity_sync_state`, so a batch
is never the same batch twice. That matters most for mentions: a post whose text
names nothing we know gets no rows, and without a cursor those posts pile up at
the front of the queue until the walk stops moving and `remaining` freezes.
`remaining` is therefore a property of the corpus (how many posts have no
mention rows at all), and `wrapped` is how you know the walk finished.

## Two traps worth knowing

- **`sql.join` does not exist on the production driver.** `@neondatabase/serverless`
  has only `query`, `unsafe` and `transaction`. The local `pg` client that the
  tests use does implement `join`, so a statement built with it passes every test
  and throws in production. That is why `entity_mentions` stayed empty while its
  cron returned 500 to a real run and 200 to a dry run. Statements that carry a
  list now pass it as one JSON parameter (`jsonb_to_recordset`), and
  `tests/entities/driver-portability.test.ts` fails if `sql.join` comes back.
- **AniList refuses GET.** A GET answers 404 with "Use POST request to access
  graphql subdomain". Both the search and the bulk jobs POST a JSON body, which
  is why `safeFetch` takes an optional body (and drops it on a redirect).

## Checking it worked

- `GET /api/cron/entities-sync?dry=1` returns per-kind counts, the cursor and
  `remaining` (entities with an AniList id, and how many still lack a cover).
- `GET /api/cron/entities-sync?mode=refresh&dry=1` returns `refreshed`, `failed`
  and any `missing` ids AniList did not recognise.
- `GET /api/cron/entity-mentions?dry=1` returns `scanned`, `written`, `remaining`.
- A news post's log line ends with `(entities: N)` when mentions were written.
- An article body shows linked names, and `/topics/[type]/[slug]` lists them,
  with the summary, the infobox and the attributed synopsis.
