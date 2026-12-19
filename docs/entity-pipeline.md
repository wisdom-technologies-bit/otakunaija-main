# Entity pipeline and the cron jobs it needs

How OtakuNaija turns article text into linked names, topic pages and related
articles, and what has to run for it to stay current.

## The pieces

| Piece | Code | What it does |
| --- | --- | --- |
| Entity table | `docs/sql/entities-53.sql` | `entities`, `entity_mentions`, the AniList cache. Run once if it is not already there. |
| AniList sync | `lib/entities/anilist-sync.ts` | Pulls popular anime, manga, staff and studios into `entities`. Idempotent on `(type, anilist_id)`. |
| Mention detection | `lib/entities/detect.ts` | One Aho-Corasick pass over the article text. Counts occurrences, records the first position. |
| Mentions at publish | `lib/news/publish.ts` | After a news post is inserted, writes `entity_mentions`. Best effort: never fails a publish. |
| Mentions backfill | `app/api/cron/entity-mentions` | Same detection over older posts that have no mention rows yet. |
| Inline links | `lib/entities/autolink.ts` | First mention of each entity in the body becomes a link to `/topics/[type]/[slug]`. |
| Related articles | `lib/related.ts` | Shared tags first, then category, then recency. |
| Similar articles | `lib/related.ts` + `lib/blog/embeddings.ts` | pgvector cosine when the extension is installed, Postgres full-text otherwise. |
| Embeddings backfill | `app/api/cron/post-embeddings` | Fills `posts.embedding` for older articles. |

## SQL to run in the Neon editor

1. `docs/sql/entities-53.sql` (only if the entity tables are missing).
2. `docs/sql/similar-embeddings.sql` (adds the `vector` extension, the
   `posts.embedding` column and the cosine index).

Both are idempotent. Nothing in the app breaks before they run: the entity
reads are feature-detected and the similar-articles section falls back to
full-text.

## Cron setup

Every route below takes `Authorization: Bearer $CRON_SECRET` and answers 401
without it. Schedule them with whatever your host offers (Enzonic cron, a
GitHub Action, cron-job.org, or a VPS crontab) by calling the URL with curl.

```bash
curl -sS -H "Authorization: Bearer $CRON_SECRET" \
  "https://otakunaija.name.ng/api/cron/news"
```

| Route | Suggested schedule | Notes |
| --- | --- | --- |
| `/api/cron/news` | every 30 minutes | Existing pipeline. Now also writes entity mentions for each new post. |
| `/api/cron/entities-sync?pages=2` | once a day | 50 records per page, 800ms apart. Keep `pages` small; run it daily rather than one long sweep. |
| `/api/cron/entity-mentions?limit=25` | every 15 minutes until `remaining` is 0 | Then remove the schedule. One-off catch-up for articles published before mentions existed. |
| `/api/cron/post-embeddings?limit=50` | every 15 minutes until `remaining` is 0 | Then remove the schedule, or leave it weekly as a safety net. |

Order for a first run on a fresh database: sync entities first (so the matcher
has names), then mentions, then embeddings.

`dry=1` on the sync and the mentions route reports counts without writing.

## Checking it worked

- `GET /api/cron/entities-sync?dry=1` returns `records` and per-kind counts.
- `GET /api/cron/entity-mentions?dry=1` returns `scanned`, `written`, `remaining`.
- A news post's log line ends with `(entities: N)` when mentions were written.
- An article body shows linked names, and `/topics/[type]/[slug]` lists them.
