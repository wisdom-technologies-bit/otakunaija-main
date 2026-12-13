# Prompt 53 report — entities, mentions and the knowledge layer

Branch: `entities-53`, cut from `main` at `bfc6796` (PR #61, which merged
`studio-52` at `f8ab70f`) and rebased onto `main` at `940e4ad` once the partner
pages landed. One commit per numbered part. Tip: `5fcf48a`.

This file is written as the work lands, so every claim below was checked
against the tree at the commit named for that part.

---

## 0. Owner action to do first (do not forget)

**The link-check cron is an OWNER action.** This repository has no scheduler
config. Create a daily job (Render cron job, GitHub Action, or any scheduler)
that calls:

```
POST/GET https://otakunaija.name.ng/api/cron/link-check
Authorization: Bearer $CRON_SECRET
```

Nothing in this prompt can create that job for you. Until it exists,
`studio_link_checks` only fills when someone presses "Check now" in the review
screen or the editor's Checks tab.

---

## Part 0 — the SSRF hotfix gate (read-only verification)

Verdict: **the hotfix is in place and complete; nothing needed fixing in the
three named paths.** One extra hole was found and closed (see 0.4).

### 0.1 One shared fetcher

`lib/net/safe-fetch.ts` is the only module that resolves a caller-supplied host.
`link-check`, `import-image` and the submission `source-fetch` all import it and
nothing else:

| Path | Import | Call |
| --- | --- | --- |
| `lib/studio/link-check.ts` | `lib/studio/link-check.ts:18` | `:78` (`safeFetch`) |
| `lib/studio/import-image.ts` | `lib/studio/import-image.ts:17` | `:87` (`safeFetch`) |
| `lib/contributors/source-fetch.ts` | `lib/contributors/source-fetch.ts:22` | `:86` (`safeFetch`) |

No caller reaches for `fetch()` for a URL a contributor supplies.

### 0.2 Rule-by-rule check against the brief

| Rule | Where | Status |
| --- | --- | --- |
| DNS resolved first | `safe-fetch.ts:318` `resolvePinned` | ok |
| Every resolved address checked, not just the first | `safe-fetch.ts:329-334` | ok (refuses on ANY private answer) |
| IPv4 ranges: 0/8, 10/8, 100.64/10, 127/8, 169.254/16, 172.16/12, 192.168/16, 192.0.0/24, 198.18/15, multicast | `isPrivateIpv4` `safe-fetch.ts:186-200` | ok |
| IPv6: `::1`, `fc00::/7`, `fe80::/10`, plus `::`, `fec0::/10`, `ff00::/8`, `2001:db8::/32` | `isPrivateIpv6` `safe-fetch.ts:202-243` | ok |
| IPv4-mapped and NAT64/6to4 tails judged as the embedded IPv4 | `safe-fetch.ts:209-231` | ok |
| Alternative IPv4 literals (decimal, octal, hex, short forms) normalised before the check | `parseIpv4Literal` `safe-fetch.ts:141-173` | ok |
| Connection pinned to the checked IP | `pinnedLookup` `safe-fetch.ts:341-362`, `defaultTransport` `:364-370` | ok (undici `Agent` with a `lookup` that only answers the checked address; TLS `servername` stays the hostname) |
| Redirects manual, max 3, each hop re-validated | `safe-fetch.ts:487-505` | ok |
| Ports 80/443 only | `checkFetchUrl` `safe-fetch.ts:290-292` | ok |
| No userinfo in the URL | `safe-fetch.ts:288` | ok |
| Body streamed with a hard byte cap | `readCapped` `safe-fetch.ts:396-412` | ok (plus a `content-length` pre-check at `:509`) |
| One total timeout | `safe-fetch.ts:451-460` | ok |
| No cookies, no forwarded caller credentials | header set is exactly `options.headers`; no cookie jar | ok |

Unit coverage already exists in `lib/net/safe-fetch.test.ts` and
`lib/contributors/source-fetch.test.ts` and both pass in the baseline run.

### 0.3 What this means for Part 2

The AniList importer (`lib/entities/anilist.ts`, Part 2.3) fetches only
`https://graphql.anilist.co` with no user input in the host, so it does not need
the guard. Cover images it returns are downloaded **through `safeFetch`** before
being re-uploaded to Cloudinary, so an AniList answer that pointed at a private
host could not be used to probe the network.

### 0.4 One extra hole found and closed

`app/actions/admin.ts:122` fetched `input.cover_image` with a bare `fetch()` when
a news-automation prefill (`?newsId=`) was used. The URL comes from the news
feed, not from a contributor, and the path is admin-only, so it was outside the
three named callers — but it was still a server request to a URL the server did
not choose. It now goes through `safeFetch` with an 8 MB cap and the same
timeout (`app/actions/admin.ts:120-130`). No behaviour change for a normal
Cloudinary or news-feed image.

---

## Part 1 — finishing Prompt 52

### 1.1 Debug leftovers

`check-layout.mjs` was already gone from `main`. Two other root-level debug
files were still tracked and are deleted in this part: `shot.mjs` (a throwaway
screenshot script that hard-coded `/tmp/shots`) and `studio-probe.test.ts` (a
probe that asserted the seed data, not behaviour, and ran as part of the suite).

`scripts/` is kept: it is the dev harness (`dev-db/`, `verify/`, `studio/`) and
the bundle measurement, not debug leftovers.

### 1.2 Slug redirects: `/admin/studio/redirects`

- Screen: `app/(admin)/admin/studio/redirects/page.tsx:1` — list, search by old
  slug / new slug / article title, delete, add by hand.
- Add form: `components/admin/redirect-form.tsx:1` — pick an article (default)
  or type a slug.
- Rules: `lib/studio/slug-redirects.ts:150` `addManualRedirect` refuses a loop
  (walks forward up to five hops), refuses a chain (the destination must not
  itself be a redirect source), and refuses a target that does not exist. A
  redirect that shadows a live post is allowed and banner-ed, because the post
  wins and the editor needs to know.
- Verified: unit-tested through the screen's actions in
  `tests/studio-redirects.test.ts` (loop, chain, missing target, shadow). Driven
  in a browser as admin: see the screenshots list at the end.

### 1.3 The media library

- Filters, search, usage and pagination: `lib/studio/media-assets.ts:200`
  `listMediaLibrary` (kind, uploader, used/unused, date range, filename / alt /
  credit search, 40 per page with a total).
- Usage is counted from the documents themselves (`posts.content_json` and
  `contributor_submissions.content_json`), not from a link table: the document
  is what the reader sees.
- Delete: `lib/studio/media-assets.ts:300` `deleteUnusedMediaAsset` refuses a
  used asset, destroys the file in Cloudinary through the signed API, then
  removes the row. The screen hides the button for a used asset and requires a
  "confirm" checkbox that the action checks again.
- "Insert from library": `components/studio/media/library-picker.tsx:1`, served
  by `app/api/studio/media/route.ts:1` (a contributor sees only their own
  uploads, an admin sees all, decided from the session). Picking an image opens
  the ordinary image dialog with the asset's saved alt/credit prefilled and
  editable, so the accessibility gate is not skipped.
- Defaults: `app/actions/studio-media.ts:1` writes the alt/credit a FUTURE use
  starts with. The checkbox in the image dialog says, in the UI, that it never
  changes a published article.

### 1.4 Link results on the review screen

- `lib/studio/link-checks-store.ts:1` reads `studio_link_checks` by NORMALISED
  URL (tracking parameters stripped) and returns a verdict: all ok / n broken /
  n unverified / never checked / no links.
- The review screen renders it with the broken URLs listed
  (`app/(admin)/admin/submissions/[id]/page.tsx`), and a "Check now" button that
  is admin-only and rate limited to one sweep per article per minute and ten a
  minute overall (`app/actions/studio-admin.ts` `runLinkCheckAction`).
- The cron now writes the same normalised key, so the two agree.

### 1.5 The image importer, end to end

`tests/studio-import-image.test.ts` starts a real HTTP server on 127.0.0.1 and
drives `fetchRemoteImage` against five fixtures: a JPEG, a PNG behind a `.jpg`
URL with a lying content type, a 9 MB file, an HTML page, and a redirect to
169.254.169.254. Results: JPEG imported, PNG correctly identified as PNG,
oversized refused with 413 before download, HTML refused with 415, the redirect
to link-local refused with 400.

The fixture host is let through by an injected resolver plus
`allowPrivateHosts`, and that hatch is LOOPBACK ONLY and dead in production:
`privateFetchAllowed()` (`lib/net/safe-fetch.ts`) returns false whenever
NODE_ENV is "production", and a test sets NODE_ENV=production and asserts it.

Two real bugs in the shared fetcher were found by this test and fixed:

1. `discardBody` destroyed an undici body without an `error` listener, so a
   redirect produced an unhandled `UND_ERR_ABORTED` and could take the process
   down (`lib/net/safe-fetch.ts:445`).
2. An IP LITERAL returned early from `resolvePinned` without the private-range
   check, so a literal was only ever judged by `checkFetchUrl`. That was safe
   while the literal check could not be bypassed, but it meant the two layers
   disagreed; both now check (`lib/net/safe-fetch.ts:340`).

Not done: pasting each fixture into the editor in a browser. The paste path
(`lib/studio/smart-paste.ts` → `/api/studio/import-image` → `fetchRemoteImage`)
calls the same function these tests drive; the browser step is listed under
"Not done and why" because the fixture server cannot be reached from the app
process without the test hatch, which is deliberately unavailable to a running
`next start`.

### 1.6 The cron reminder

Stated at the top of this report: `/api/cron/link-check` exists and is correct,
but creating the daily job is an OWNER action. This repository has no scheduler
config.

---

## Part 2 — the entity database

### 2.1 Tables

`docs/sql/entities-53.sql` (rollback in `docs/sql/entities-53-rollback.sql`).
Applied twice to the local database to prove idempotency.

- `entities` — `lib/entities/queries.ts:1` reads it; the schema carries the type
  check, `unique (type, slug)`, partial unique indexes on `anilist_id` / `mal_id`
  / `tmdb_id` (only when present), a 300-character cap on `summary` and a
  10-alias cap, `site_series_id` as a real foreign key to the existing `series`
  table (linked, not duplicated), `status`, `merged_into_id`, and audit columns.
- `entity_mentions` — `unique (entity_id, source_type, source_id)`, indexed by
  source and by entity.
- `entity_edits` — append-only audit with a jsonb diff.
- `entity_anilist_cache` — 24-hour cache for AniList answers.

Search: three GIN indexes (`name`, `native_name` trigram, `aliases` array). The
first attempt built one index over `name || native_name || array_to_string(aliases)`
and Postgres refused it: `array_to_string` is STABLE, not IMMUTABLE, so it cannot
appear in an index expression. That is why there are three indexes and the alias
scan is `EXISTS (SELECT 1 FROM unnest(aliases) …)`.

Feature detection: `entitiesAvailable()` (`lib/entities/queries.ts:29`) caches
`to_regclass('public.entities')`. Every screen checks it and shows a staff-only
"database update pending" notice; the public `/topics` pages 404 and the sitemap
adds nothing. Verified in the browser with the SQL applied; the pending branch is
unit-tested through the `null` returns of each reader.

### 2.2 Admin `/admin/entities`

List, search (name / native name / alias), filter by type and status, paginate:
`app/(admin)/admin/entities/page.tsx:1`. Create and edit with the per-type facts
form, aliases, image URL + required alt + required credit, series link, merge,
hide, delete-if-unreferenced: `app/(admin)/admin/entities/[id]/page.tsx:1` and
`components/admin/entity-form.tsx:1`. The pending queue with approve / reject +
reason is on the list screen. Actions: `app/actions/entities.ts:1`.

Deleting records no audit row: `entity_edits` cascades, so a hard delete takes its
own history with it. Hide and merge keep history, and those are the normal routes
(`lib/entities/queries.ts` `deleteEntity`).

### 2.3 AniList import

`lib/entities/anilist.ts:1` — search for anime, manga, characters, staff and
studios through the shared safe fetcher only; 24-hour DB cache; a local 60/minute
throttle in front of the API; one retry honouring `Retry-After`; `logOnce` so a
broken API writes one line, not one per keystroke; and every failure returns
`busy` with the message "AniList is busy, try again in a minute." The UI shows it
(`components/admin/anilist-search.tsx:1`). An empty list is only ever "AniList
answered and had no match".

`lib/entities/import.ts:1` — cover re-uploaded to Cloudinary through the safe
fetcher (never hotlinked), names mapped to name / native_name / aliases, facts
filled from AniList (format, episodes, chapters, volumes, status, year, studios,
genres, role), summary left empty for a human, duplicate guard by
`(type, anilist_id)`.

### 2.4 Contributor suggestions

`lib/entities/suggestions.ts:1` — pending entity, visible only to its proposer and
admins, five a day counted from rows (not memory), approve makes it active,
reject deletes it and notifies the contributor with the reason.

### 2.5 Public pages

`app/(site)/topics/[type]/[slug]/page.tsx:1` — server-rendered with
`revalidate = 300`; header, infobox, summary, body through the sanitiser,
"Articles about {name}" paginated from `entity_mentions` joined to published posts
only, "Related" from co-mentions, "Watch on OtakuNaija" when a series is linked,
JSON-LD (TVSeries / Book / Person / Organization / Event / Thing) plus
BreadcrumbList, canonical, OG image, `noindex` when thin, 301 when merged, 404
when hidden or pending. Index with type tabs and search:
`app/(site)/topics/page.tsx:1`. Sitemap: `app/sitemap.ts` adds active non-thin
entities only. No existing public URL changed.

Verified in a browser (admin, 1280x800 and 360x740, light and dark): created an
entity through the hand form, saw "Created.", found it in the admin list, opened
`/topics/anime/browser-check-…`, confirmed the `<aside>` infobox with `dl/dt/dd`,
the `TVSeries` JSON-LD, and the search hit on `/topics`. Screenshots in
`/tmp/shots53` (`entities-*`, `new-*`, `topics-*`, `flow-*.png`).

Unit tests: `tests/entities/entities.test.ts` (13), `tests/entities/anilist.test.ts`
(7), `tests/entities/authorization.test.ts` (4).

---

## Part 3 — mentions in the editor

### 3.1 The node

`entityMention` is an inline atom in `lib/studio/schema.ts:106-134`: `{entityId, label}`,
rendered as `span[data-entity-mention]`. It is in the shared schema, so the server
validates it with the same rules the editor uses.

- `lib/studio/validate.ts:81-110` — `entityMention` in the attribute allowlist, and a
  rule that refuses an id that is not a positive integer or a label that is missing
  (`mention_id`, `mention_label`).
- `lib/studio/serialize-markdown.ts:167-176` — markdown gets the **label**, never a slug.
  Markdown feeds RSS, the newsletter and search, none of which resolve entity IDs, and a
  slug baked into markdown would go stale on the first rename. Consequence, stated
  plainly: a document converted to markdown and back keeps the words and loses the link.
- `components/studio/render/document.tsx` — `entities` map prop; a mention renders as
  `<a class="entity-mention" href="/topics/<type>/<slug>">` when the id resolves, and as
  plain text when it does not.
- `app/(site)/blog/[slug]/page.tsx:93-97` — one `entityLinkMap()` query per article, never
  one per mention. Reader pages do not call AniList or any external API.

### 3.2 The picker

`components/studio/editor/entity-picker.tsx`, triggered from `studio-editor.tsx` on `@` or
`[[` (regex at `studio-editor.tsx:311-330`). Local search is 150 ms debounced against
`/api/entities/search` (signed-in only, `app/api/entities/search/route.ts`). When nothing
local matches: an admin gets "Search AniList" and can import without leaving the article
(`importAniListResultAction`); a contributor gets "Suggest new", which writes a pending
entity. An AniList failure says the service is busy, never "no results".

Insertion replaces the trigger text and leaves the caret after the mention.

**Bug found by driving it:** the picker was rendered inside the editor shell, which carries
a `transform`, so `position: fixed` resolved against that box and the phone sheet sat 600px
above the bottom of the screen. It is now portalled to `document.body`
(`entity-picker.tsx:280-288`). Measured after the fix at 360x740: sheet bottom = 740.

### 3.3 Auto-suggest

`lib/studio/checks/mentions.ts`, registered in `runChecks`. Four rules, none of them
blocking: pending entity (info), hidden/merged entity (warn), same entity twice in a
paragraph (info), and a plain-text name that matches an active entity (info, with
"Link first occurrence of each" in the Checks panel). The rule is silent when the caller
has no entity list, so a server save never invents advice.

Entity terms reach the editor in one fetch per session (`/api/entities/terms`, active
entities plus the writer's own pending ones).

### 3.4 Slash menu

`entity-mention` is now `available: true` in `lib/studio/blocks.ts:260-270`. The other three
Stage 3 blocks stay unavailable until their nodes exist in Part 4; `tests/studio/blocks.test.ts`
now asserts exactly that instead of "all four are unavailable".

### 3.5 Server

`lib/studio/mentions.ts` collects mentions from the validated document (count and first
position per entity) and `syncMentions` rewrites the rows for one article in a single
statement: a CTE deletes and re-inserts, because the Neon HTTP driver has no
multi-statement transaction, so a reader never sees a half-rewritten article.

Wired at: admin publish (`app/actions/studio-editor.ts:418-421`), contributor submit
(`:247-251`), contributor approve (`lib/contributors/publish.ts`), contributor unpublish
(clears the rows, because the post row is deleted and would otherwise leave orphaned
mentions).

### Verification

- `tests/studio/mentions.test.ts` — 10 tests: id survives validation and normalisation,
  bad id and missing label rejected, repeat counting and first position, markdown carries
  the label and no slug, stripping keeps the words, suggestions and findings, silence
  without an entity list.
- Full suite: 1006 passed, 3 failed — all three are the pre-existing
  `lib/news/rewrite.test.ts` failures, unchanged.
- `next build` clean; `tsc --noEmit` clean apart from the three pre-existing errors
  (`anilist-backfill/page.tsx:8`, `poll-detail-client.tsx:55`, `ui/chart.tsx:53`).
- Browser, admin studio at 1280x900: typing `@` opens the picker (1 listbox), arrow +
  Enter inserts `span[data-entity-mention="165"]` followed by a space.
- Browser, 360x740 touch: `[[` opens the sheet pinned to the bottom (740/740), Escape
  closes it.
- Browser, reader: a post containing a mention renders
  `<a href="/topics/anime/browser-check-mxgq6sat">`; the article HTML contains no
  tiptap or prosemirror reference.

---

## Part 4 — the layout blocks

### 4.1 Infobox

Node `infobox` (`lib/studio/schema.ts:140-165`), attrs `{title, entityId, rows[{label,value}]}`.
Max 12 rows, label ≤ 60, value ≤ 200, enforced in `lib/studio/validate.ts` — the
server refuses the shape it cannot render, and refuses nothing else.

Two ways it appears, one look:

- inside an article, from the block;
- on an entity page, generated from the entity's own `facts` through
  `lib/studio/infobox-templates.ts` (`components/topics/entity-infobox.tsx`). Facts
  live on the entity, not in each article, so editing a studio name once updates every
  page that shows it.

Reader: `<aside>` with a `<dl>`, label column and value column.

### 4.2 Timeline

Node `timeline`, attrs `{title, items[{date,label,detail}]}`, max 20 entries. Rendered
as an `<ol>` with `<time>` per entry, in stored order (the writer's order is the
meaning). Markdown gets `- **2024-04:** Season one — Twelve episodes`.

### 4.3 Comparison

Node `comparison`, attrs `{title, columns[2..4], rows[{label, values[]}]}`. A row whose
values do not match the column count is refused, because a ragged table is a rendering
bug waiting to happen. The node view normalises rows when a column is added or removed,
so the editor cannot produce the shape the validator rejects.

Reader: a real `<table>` with `<th scope="col">` and `<th scope="row">`, horizontally
scrollable at 360px rather than squashed.

### 4.4 Spoilers

The block already rendered as native `<details>` (keyboard accessible, zero reader JS).
What was wrong is that a spoiler inside a spoiler looked identical to its parent. Now
`components/studio/render/spoiler-reveal.tsx` marks the element `data-spoiler` and
`app/globals.css` gives a nested spoiler an indent, a dashed edge and a quieter summary.
Nesting is accepted by the schema (`content: "block+"`) and validated as-is.

### Editing

`components/studio/editor/block-editors.tsx` — TipTap node views, so the block is edited
where it sits, one undo step per change, no dialog tracking a position. Registered in
`studio-editor.tsx` (the node views live in the editor, not in `schema.ts`, so the server
can import the schema without React).

### Verification

- `tests/studio/blocks-stage3.test.ts` — 12 tests: shapes accepted, over-long and ragged
  shapes refused, markdown fallbacks, and a document containing all three validating and
  producing no block findings.
- `tests/studio/spoiler-nesting.test.ts` — 4 tests: nesting validates, both labels reach
  markdown, the reader uses `<details>`, and the nesting CSS exists.
- `tests/studio/blocks.test.ts` — now asserts every Stage 3 block is available, names the
  action its switch handles, and that no available block still says "coming soon".
- Full suite: 1023 passed, 3 failed (the same pre-existing `lib/news/rewrite.test.ts`).
- `next build` clean.
- Browser, admin studio at 1280x900 and 360x740: `/infobox`, `/timeline` and
  `/comparison` each insert through the slash palette, the node view appears, and typing
  into a row sticks.
- Browser, reader: a post containing all three blocks plus nested spoilers renders the
  infobox rows, the `<time>` entries, the comparison table, and two nested
  `<details data-spoiler>`.
- Entity page: setting `facts` on an entity shows the labelled rows (Studio, Episodes,
  Aired) through the shared templates.

---

## Part 5 — what the reader sees

### 5.1 Hover cards

`components/topics/mention-cards.tsx`, loaded by `mention-cards-lazy.tsx`.

- The article page renders the loader, not the island. The loader waits for the
  browser to be idle, or for the first hover/focus on a mention, then imports the
  island as its own chunk. A reader who never touches a mention never downloads it.
- Card data comes from `/api/entities/card?id=`, which reads the database only and is
  cached for a minute. A reader request never reaches AniList.
- Mouse: 220 ms delay, so sweeping across a paragraph does not flash cards.
  Keyboard: focus shows it, Escape dismisses it. Touch: nothing appears; the tap follows
  the link, which is what a mention is for.
- **Bug found by driving it:** the first hover is what loads the island, so that hover
  happened before any listener existed and nothing appeared until a second hover. The
  island now checks whether the pointer is already on a mention when it mounts.

### 5.2 Mentioned in this article

Server-rendered from `entitiesForPost(post.id)`: the rows written at publish, in reading
order, as plain links. No JavaScript, and it cannot disagree with the links in the body
because both come from the same rows.

### 5.3 More about the same subjects

`relatedPostsByEntity(postId)` ranks other published articles by how many entities they
share, most shared first. It is separate from the existing category-based "Related
articles" and renders nothing when no article shares a subject, rather than filling the
slot with something unrelated.

While wiring this I found the query reading `posts.cover_image_url`, a column that does
not exist, and the failure was swallowed into an empty list. It now reads `cover_image`,
and any non-"missing table" error is logged once per message instead of looking like "no
related articles".

### Verification

- `tests/entities/reader-modules.test.ts` — 4 tests against local Postgres: reading order
  of mentions, ranking by shared subjects (2 shared before 1), the article never listing
  itself, and an article with no mentions producing nothing.
- Full suite: 1027 passed, 3 failed (the same pre-existing `lib/news/rewrite.test.ts`).
- `next build` clean.
- Browser, 1280x900: hovering a mention shows the card (type, name, summary, link);
  focusing the link shows it; Escape hides it; no page errors.
- Browser, 360x740 touch: no card is ever rendered, and the mention's href is
  `/topics/anime/...`.
- Reader HTML: "Mentioned in this article" and "More about the same subjects" both render,
  the second naming the other article that shares the subject.

---

## Part 6 — telling writers what the studio does

### 6.1 Writers' handbook — **status corrected to `partly` (see REPORT-54)**

> **Correction (reader-54, Part 0).** The prose below describes what was built, and it is
> accurate about *that*: a hard-coded page. It is **not** an editor-maintained handbook.
> There is no `handbook_pages` table, no `/admin/studio/handbook` editor, no revision
> history, no "Last updated", no "Was this helpful?" widget, no `/contributor/help` copy
> inside the dashboard shell, and no first-run tour. `tests/contributors/handbook.test.ts`
> reads the hard-coded page, so it only proves the page and the block registry agree, not
> that an editor can change anything. Status: **partly**. REPORT-54 Part 1.1 finishes it.

`app/(site)/contributors/handbook/page.tsx`, at `/contributors/handbook`. Static prose:
no database, no session, no feature flag, so it is readable before someone signs up and
cannot break when a table is missing.

Twelve sections, in the order a writer meets them: starting an article, the block
palette, infoboxes, timelines, comparisons, spoilers, mentions, images and alt text,
links and the checker, the Checks panel and what actually blocks a submission,
submitting for review, and what to do when something looks wrong.

It uses **the palette's own labels**, not friendlier invented ones, so "Infobox" in the
handbook is "Infobox" in the `/` menu. `tests/contributors/handbook.test.ts` reads
`lib/studio/blocks.ts` and fails if any available block is missing from the page, so the
two cannot drift.

Linked from the public contributors page (next to "Read the guidelines") and from the
studio help page.

### 6.2 Editor broadcasts — **status corrected to `partly` (see REPORT-54)**

> **Correction (reader-54, Part 0).** Broadcasts are **dashboard only**. There is no email
> delivery, no queue, no throttle, no send log, no retry and no "dashboard + email" choice.
> Status: **partly**. REPORT-54 Part 1.3 adds email delivery through the transactional
> helper.

`contributor_broadcasts` (in `docs/sql/entities-53.sql`, additive and idempotent; drop in
the rollback file). Columns: title, body, level (`info`/`notice`/`urgent`), author, created
at, optional expiry, optional archived at.

- **Admin:** `/admin/broadcasts` (`app/(admin)/admin/broadcasts/page.tsx`,
  `components/admin/broadcasts-manager.tsx`). Compose, choose a level, optionally set an
  expiry in days, send. The history shows live, expired and archived notes, and archiving
  keeps the record rather than deleting it.
- **Writer:** `components/studio/broadcast-banner.tsx` at the top of the contributor
  dashboard, above the attention strip. A server component, so a note costs no reader or
  writer JavaScript. `urgent` uses `role="alert"`, the others `role="status"`.
- **Internal by construction:** nothing on the public site renders it, and
  `tests/contributors/broadcasts.test.ts` asserts that the blog, home and contributor
  pages do not reference the banner.
- Reads are feature-detected: before the SQL is applied the table is missing and the
  dashboard simply shows no note, rather than a 500. The admin page says to run the SQL.
- Both actions call `requireAdminSession()` inside the action, not only in the page, so the
  endpoint is guarded whatever calls it.

### 6.3 Inline review comments — **status: `not done` (see REPORT-54)**

> **Correction (reader-54, Part 0).** REPORT-53 claimed Part 6 complete, but **inline review
> comments do not exist**: there is no `submission_comments` table, no anchoring, no reply,
> no resolve, no "detached" state, and "Request changes" is a single free-text note. The
> review screen has no comment surface at all. Status: **not done**. REPORT-54 Part 1.2
> builds it.

### Verification

- `tests/contributors/broadcasts.test.ts` — 7 tests against local Postgres: create and
  show, empty title refused, over-long body refused, an expired note stays out of the
  banner but stays in history, archiving hides without deleting and is idempotent, both
  actions guarded, and the banner is studio-only.
- `tests/contributors/handbook.test.ts` — 4 tests: every available block is documented,
  both mention triggers are described, no "coming soon" promises, and the page is linked
  from the two places writers look.
- Full suite: 1039 passed, 3 failed (the same pre-existing `lib/news/rewrite.test.ts`).
- `next build` clean; `tsc --noEmit` clean apart from the three pre-existing errors.
- Browser, 360x740 and 1280x900: the handbook renders 12 sections with no horizontal
  overflow and no page errors.
- Browser, admin at 1280x900: filling the composer and pressing "Send to writers" shows
  the confirmation and the note at the top of the history.
- Browser, writer at 360x740 and 1280x900 (real contributor cookie): the note appears at
  the top of the dashboard, dated, with no horizontal overflow. Archived and expired notes
  do not appear.

---

## The final pass

### Baseline: old posts still render exactly as they did

`scripts/verify/baseline-diff-53.mjs` builds `main` in a worktree on port 3211, serves the
same database, and compares the article body text of both servers in a real browser,
reading the same node the reader sees (`[data-studio-article]` for JSON posts, the legacy
`.prose-anime` for markdown). Sidebar and other time-dependent furniture is excluded, so a
difference would mean a rendering difference, not a clock.

Result on 2026-12-11:

```
baseline-stage2-check:                        IDENTICAL (142 chars, 2f4be3384a63 vs 2f4be3384a63)
solo-leveling-season-3-everything-we-know:    IDENTICAL (791 chars, af61ca5d0206 vs af61ca5d0206)
best-shonen-anime-for-beginners:              IDENTICAL (416 chars, 61edd22cd60e vs 61edd22cd60e)
```

The first is a Stage 1/2 JSON document (heading, marks, link, callout, bullet list,
subheading); the other two are markdown posts. The baseline worktree and the throwaway
post were removed afterwards.

### Where the work stands

| Part | State | Commit |
| --- | --- | --- |
| 1. Entity database, importer, `/topics`, contributor suggestions | done | `7e3f4c5` |
| 2. Admin studio on the same editor, redirects, media library, link verdicts | done | `8fd9571` |
| 3. Mentions in the editor, stored as ids, resolved at render | done | `9da632f` |
| 4. Infobox, timeline, comparison, nested spoilers | done | `3eebec8` |
| 5. Hover cards, mentioned-in module, related by subject | done | `6df221e` |
| 6. Writers' handbook, editor broadcasts | **partly** — 6.1 static prose only, 6.2 dashboard only, 6.3 inline comments not done (corrected in reader-54 Part 0) | `27f49dc` |

### Final verification

- `npx tsc --noEmit`: 3 errors, all pre-existing and untouched by this work —
  `app/(admin)/admin/anilist-backfill/page.tsx:8`, `components/poll-detail-client.tsx:55`,
  `components/ui/chart.tsx:53`.
- `npx vitest run` with `.env.local` and local Postgres: **1039 passed, 3 failed, 14
  skipped** across 96 files. The 3 failures are `lib/news/rewrite.test.ts`
  (`findVerbatimOverlap` twice, and the mocked-Groq retry test), which fail on `main` too.
- `npx next build`: clean.
- Browser checks, each recorded in its part's section above: admin studio at 1280x900 and
  360x740 (mentions, the three blocks, editing a block in place), reader at 1280x900
  (hover card, mentioned-in module, related by subject, nested spoilers), reader at
  360x740 (bottom sheet at 740/740, no hover card, no overflow), admin broadcasts at
  1280x900, contributor dashboard banner at both widths, handbook at both widths.

### Known limits, stated rather than hidden

1. **A mention does not survive a round trip through markdown.** The markdown fallback is
   the label on purpose (RSS, newsletter and search cannot resolve entity ids), so
   JSON -> markdown -> JSON keeps the words and loses the link. The JSON is the record; the
   markdown is a projection.
2. **The entity page's "articles that mention this" list is not paginated beyond 12 per
   page.** Fine at the current size; a topic with hundreds of articles would want a
   "load more".
3. **Broadcasts are not emailed.** They appear on the dashboard for signed-in writers. A
   writer who never signs in does not see them; emailing would need the newsletter sender,
   which this work is not allowed to touch.
4. **The hover card is article-only.** Entity pages show their own links without it, since
   the reader is already on a topic page.
5. **`/api/entities/terms` is fetched once per editor session with `force-cache`.** A newly
   approved entity appears in the picker on the next session, not mid-article. The picker
   itself always searches live.

---

## After the rebase onto the new main

`main` moved while this branch was being finished (partner pages, the Anime Art Academy
feature, the radio listening guide, plus small changes in `lib/contributors/publish.ts`
and `lib/contributors/repo.ts`). The branch was rebased onto `940e4ad` with no conflicts:
the ten commits sit on top of the new main, and main's `jsonb_build_object` casts and this
branch's mention sync both survive in `lib/contributors/publish.ts`.

Re-verified after the rebase, not assumed:

- Article rendering is byte-identical to the baseline captured from `main`. The body text
  digests match exactly: `solo-leveling-season-3-everything-we-know` `af61ca5d0206`,
  `best-shonen-anime-for-beginners` `61edd22cd60e`, and the Stage 1/2 JSON post
  `2f4be3384a63`.
- Full suite: **1064 passed, 3 failed, 14 skipped** across 98 files. The 3 are the
  pre-existing `lib/news/rewrite.test.ts` failures.
- `npx next build` clean; `npx tsc --noEmit` still only the three pre-existing errors.
- Browser: the mention picker inserts at 1280x900; all three layout blocks insert and edit
  at 1280x900 and 360x740; the writer banner shows at both widths; main's new pages
  (`/learn-how-to-draw-anime`, `/japanese-voice-actor-radio`) return 200 alongside
  `/topics` and `/contributors/handbook`.

### One more honesty fix: background failures are named, not swallowed

While checking the rebase I found four `.catch(() => {})` sites in
`app/actions/studio-editor.ts` and two in `lib/contributors/publish.ts` that discarded
errors from mention sync, revision checkpoints, slug-change redirects, push notifications
and the submission receipt email. None of those may fail the writer's action, but a silent
catch hides a real bug forever.

`lib/log-once.ts` now provides `logOnce(scope, error)`: logs the first occurrence of each
distinct message, drops repeats, and never throws (so it is safe inside `.catch`). Each
site is scoped by what it is, not by who calls it:

- `studio-editor.ts:248,433` and `publish.ts:199,202,316` — `logOnce("mentions", …)`
- `studio-editor.ts:163,261,379,621,666` — `logOnce("studio-revision", …)`
- `studio-editor.ts:268` — `logOnce("studio-email", …)`
- `studio-editor.ts:436` — `logOnce("studio-redirect", …)`
- `studio-editor.ts:440,512` — `logOnce("push", …)`

`tests/lib/log-once.test.ts` holds the contract: first occurrence logged, scopes kept
apart, non-Error values accepted, and no throw even when `console.error` itself throws.
