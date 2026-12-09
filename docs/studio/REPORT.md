# Prompt 52 — the writing studio

Branch `studio-52`, cut from `main`. One commit per numbered part. Nothing was
pushed to `main`, nothing was merged, no pull request was opened.

The studio is used by two people: a contributor writing a submission, and an
editor writing or fixing a live post. Both use the same editor component, so
every behaviour below is described once and applies to both unless it says
otherwise.

---

## 1. Running the SQL

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f docs/sql/studio-52.sql
```

`docs/sql/studio-52.sql` is additive and idempotent: it was applied twice in one
session with no error and no duplicate. Its rollback is
`docs/sql/studio-52-rollback.sql`, which drops only what Prompt 52 added.

Every read that depends on it is guarded by `lib/studio/features.ts:50`
(`studioFeatures()`), so the studio works before the SQL is run: the media
library page says "run the SQL" instead of a 500, an upload is still accepted
(it is just not recorded), a rename records nothing, and the reader falls
through to a normal 404.

---

## 2. What was verified, and how

After every part: `npx tsc --noEmit`, `npx vitest run` (with `.env.local`
sourced, because some suites talk to the local Postgres), `npx next build`,
then `npx next start -p 3000` and a real browser (Playwright driving the
sandbox's Chrome) for anything user-facing.

Final state of the branch:

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | 3 errors, all pre-existing (see below) |
| `npx vitest run` | 917 passed, 14 skipped, 3 failed (all pre-existing) |
| `npx next build` | exit 0 |
| Route smoke, signed in | `/contributor/articles` 200, `/contributor/articles/1/edit` 200, `/admin/studio/media` 200, `/admin/submissions/1` 200, `/blog/<slug>` 200 |

Pre-existing failures, unchanged by this work and not touched:

- `npx tsc --noEmit`: 3 errors in `lib/anilist*`, the poll detail page and
  `components/ui/chart.tsx`.
- `lib/news/rewrite.test.ts`: 3 failures (`findVerbatimOverlap` rejects a copied
  run of eight words; is punctuation and case insensitive; `rewriteArticle`
  retries then gives up).

Three suites need the local database and fail with "DATABASE_URL is not set" if
`.env.local` is not sourced: `studio-probe.test.ts`, `tests/studio/media-assets.test.ts`
and `tests/studio/slug-redirects.test.ts` (6 tests). `studio-probe.test.ts`
already behaved this way before this work. Source the env file and they pass;
the numbers in the table above are from that run.

---

## 3. Part 1 — the reported bugs

### 1.1 Documents are normalised before they are validated

The bug: a document that the editor considered fine could be rejected on submit,
and a pasted link came back with a different shape than it went in.

- `lib/studio/normalize.ts:145` — `normalizeStoredDoc` is the single door a
  stored document goes through: unknown nodes and marks are dropped, empty text
  nodes removed, attribute types coerced, so validation sees what the renderer
  will see.
- `lib/studio/validate.ts:12` — the link mark now allows `title: null`, which is
  what ProseMirror emits for a pasted link; the old allowlist rejected it.
- `lib/studio/checks/index.ts:405` — `runChecks` is the one place findings are
  produced, used by the editor tab and again on the server.
- `app/(site)/blog/[slug]/page.tsx:89` reads the stored document through the
  same normaliser, and `app/(admin)/admin/studio/[id]/page.tsx:13` redirects the
  old admin studio URL to the editor.
- Tests: `tests/studio/validate.test.ts`, `tests/studio/serialize.test.ts`,
  `tests/studio/checks.test.ts`.

### 1.2 A real uploader; no URL field anywhere

- `components/studio/media/image-uploader.tsx:58` — drag, paste or pick; shows
  progress, refuses the wrong type before uploading, and keeps the previous image
  if the new one fails.
- `lib/studio/upload-service.ts:56` — every decision about what is accepted
  (byte sniffing, per-kind size ceiling, folder derived from the session) lives
  here, not in the route, so contributor and admin cannot drift.
- `app/api/admin/upload/route.ts`, `app/api/contributor/upload/route.ts` — only
  resolve who is asking, then call the service.
- `lib/studio/media-client.ts` — the browser side: validation before the request,
  so a 20 MB file never leaves the phone.
- Used at `components/studio/editor/studio-editor.tsx:52`.
- Tests: `tests/studio/upload.test.ts`.

### 1.3 Editor routes inside the dashboard shell, with focus mode

- `app/(studio)/contributor/(editor)/layout.tsx:16` — the editor sits in the
  dashboard, not on a blank page, and the top bar can collapse.
- `components/studio/studio-shell.tsx:67` — `focusMode`, persisted per reader, so
  a writer who prefers no sidebar keeps it that way.
- Tests: `tests/studio/chrome.test.ts`.

### 1.4 Admin post pages open the studio by default

- `app/(admin)/admin/posts/[id]/edit/page.tsx:5` renders `AdminEditor`;
  `/admin/studio/[id]` is now a redirect so old bookmarks still work
  (`app/(admin)/admin/studio/[id]/page.tsx:1`).
- `components/studio/editor/admin-editor.tsx:18` — the admin side of the editor.
- `components/studio/editor/admin-meta-panel.tsx:20` — slug, author, read time,
  featured, trending.
- `components/studio/editor/tag-input.tsx:16` — tags with suggestions.
- Tests: `tests/studio/admin-routes.test.ts`.

### 1.5 Tags and read time for contributors

- `lib/studio/tags.ts:16` — `normaliseTag`: lowercase, trimmed, one spelling per
  tag.
- `lib/studio/read-time.ts:20` — `resolveReadTime`: the writer's override wins
  when set, otherwise words / 200, never below 1.
- `components/studio/editor/studio-editor.tsx:54` and `:64` — the tag input and
  the read-time field, with the automatic value shown next to the override.
- `docs/sql/studio-52.sql:20` — `contributor_submissions.read_time_override`,
  with a 1..60 check constraint.
- Tests: `tests/studio/tags-read-time.test.ts`.

---

## 4. Part 2 — the editor

### 2.1 Slash menu with a block registry

- `lib/studio/blocks.ts:47` — `BLOCKS`: one definition per insertable block, the
  single list the menu and the tests read.
- `components/studio/editor/slash-menu.tsx:67` — keyboard-first (arrows, Enter,
  Escape), positioned at the caret, closes on scroll away.
- `components/studio/editor/studio-editor.tsx:232` — opened by `/` at the start
  of an empty block.
- Tests: `tests/studio/blocks.test.ts`.

### 2.2 Autosave, on-device snapshots and 409 conflicts

- `lib/studio/local-store.ts:96` — IndexedDB snapshot per article, so a closed
  tab or a dead connection does not cost the last paragraph.
- `components/studio/editor/use-tab-lock.ts:29` — one writer per article per
  browser; a second tab is told, and can take over.
- `components/studio/editor/conflict-dialog.tsx:16` — a 409 offers the server's
  version, yours, or a diff, never a silent overwrite.
- `components/studio/editor/studio-editor.tsx:248` — `inFlight` guard. Found by
  driving the editor: two saves from one tab raced and the loser received a
  spurious 409. One save at a time, per tab.
- `components/studio/editor/studio-editor.tsx:505` — a server action cannot be
  sent with `keepalive`, so the last save on `pagehide` goes to
  `app/api/studio/draft-beacon/route.ts:31`.
- Verification: `scripts/studio/autosave-check.mjs` — 16/16 in a real browser
  (debounce, snapshot, 409, tab lock, offline, beacon), including after the
  three-pane change in 2.6.
- Tests: `tests/studio/local-store.test.ts`, `tests/studio/conflict-guard.test.ts`.

### 2.3 Smart paste and the image importer

- `lib/studio/smart-paste.ts:29` — `looksLikeImageUrl`, `planPaste` (`:40`),
  `cleanPastedHtml` (`:58`): a pasted Word or Google Docs blob becomes studio
  blocks; a pasted image URL becomes an image block.
- `lib/studio/import-image.ts:27` — `isBlockedHost` and the fetch/size/type rules
  for importing a remote image, kept pure so they are testable without a request.
- `app/api/studio/import-image/route.ts:34` — signed-in only, calls the helper.
- Wired at `components/studio/editor/studio-editor.tsx:60`.
- Tests: `tests/studio/smart-paste.test.ts`.

### 2.4 An outline that reorders whole sections

- `lib/studio/outline.ts:63` — `documentSections`: the document's sections with
  their positions, derived, never stored.
- `components/studio/editor/outline-panel.tsx:17` — the rail: click to jump,
  drag to move a whole section, keyboard alternative for both.
- Verification: `scripts/studio/outline-check.mjs` — 12/12 at 1280 and 360x740.
- Tests: `tests/studio/outline.test.ts`.

### 2.5 A reader lightbox with no JavaScript

- `app/globals.css:266` — the lightbox is `:target` and an anchor. A reader on a
  cheap phone pays nothing for it.
- `components/studio/render/document.tsx:82` — each image links to its own
  lightbox and carries the alt text as its caption.
- Tests: `tests/studio/lightbox.test.ts`.

### 2.6 One editor, three columns

- `components/studio/editor/studio-editor.tsx:844` — at `xl` the studio is
  outline rail, editor, right column; below that it is still one pane at a time.
- The editor stays mounted and is hidden with CSS rather than unmounted, so
  switching to Preview or Checks no longer re-initialises ProseMirror, loses the
  caret or interrupts autosave.
- `components/studio/editor/outline-panel.tsx:21` — `onReveal`, so a jump from
  the outline on a phone shows the document before it focuses and measures it.
- Verification: `scripts/studio/outline-check.mjs` 12/12 (both viewports),
  `scripts/studio/autosave-check.mjs` 16/16, screenshots at 1280 (rail, editor
  532px, preview) and 360x740 (rail and right column `display: none`).

### 2.7 Housekeeping

- `components/studio/empty-state.tsx:5` had no importer at all; it is now used by
  `app/(studio)/contributor/(dashboard)/articles/page.tsx:20` instead of a
  second, hand-rolled empty state.
- `scripts/studio/README.md` documents the three browser checks, the three
  variables they read, and that they only need a disposable draft.
- Bundle evidence: `/blog/best-shonen-anime-for-beginners` loads 20 scripts,
  322,424 bytes gzip, and none of them contains ProseMirror or tiptap; the editor
  route loads 505,893 bytes gzip. The reader pays for no editor code.

---

## 5. Part 3 — media and guardrails

### 3.1 A media library that records every upload

- `lib/studio/media-assets.ts:47` — `recordMediaAsset` (idempotent on
  `public_id`), `listMediaAssets`, `setMediaAssetText`. All three degrade to
  null/false when the table is absent.
- `lib/studio/upload-service.ts:56` — the accepted upload is recorded after
  Cloudinary returns, and bookkeeping cannot turn a success into an error.
- `app/(admin)/admin/studio/media/page.tsx:17` — the audit view, with "No credit
  recorded" and "No alt text recorded" called out.
- `docs/sql/studio-52.sql:39` — `studio_media_assets` and its two indexes.
- Tests: `tests/studio/media-assets.test.ts` (4), including the missing-table
  case.

### 3.2 Link checker, in the editor and on a nightly cron

- `lib/studio/link-check.ts:128` — `checkLinks`: max 25 links, 5 at a time,
  reading order preserved. `checkOne` uses HEAD then GET when HEAD is refused,
  an 8s timeout, and turns an abort into a reason instead of a throw. Only
  http(s) is fetched and loopback/private ranges are refused before any request,
  because a document is contributor text.
- `app/api/studio/link-check/route.ts:16` — signed in only.
- `app/api/cron/link-check/route.ts:86` — `Bearer $CRON_SECRET`, up to 50
  published articles per run, oldest-checked first so a backlog drains over
  nights; results upserted into `studio_link_checks`.
- `components/studio/editor/studio-editor.tsx:1349` — "Check N links" in the
  Checks tab.
- `docs/sql/studio-52.sql:65` — `studio_link_checks`, unique per article+url,
  cascade on post delete.
- Tests: `tests/studio/link-check.test.ts` (11, `fetch` injected, no network).
- Driven: 401 unsigned; signed in, one live link returns `OK (200)` and a dead
  host returns "The site could not be reached"; the cron answers 401 without the
  secret and wrote both rows for a probe article.

### 3.3 A share preview that shows the cut

- `lib/studio/social-preview.ts:62` — `buildPreview`: Google 60/160, X 70/200,
  WhatsApp 65/120, Facebook 88/200, the canonical URL, and warnings for a missing
  or short excerpt, a missing cover and a title Google will cut. `truncate` cuts
  on a word boundary.
- `components/studio/editor/social-preview.tsx:13` — the four cards, plain
  markup, the article's own cover, no platform fonts imitated.
- Placed under the article preview at
  `components/studio/editor/studio-editor.tsx:946`.
- Tests: `tests/studio/social-preview.test.ts` (9).

### 3.4 A rename leaves a redirect instead of a 404

- `lib/studio/slug-redirects.ts:24` — `recordSlugChange` upserts on `from_slug`
  then repoints anything that pointed at the old slug, so `a -> b` then `b -> c`
  leaves `a -> c` and no chain builds up. `resolveSlugRedirect` follows at most
  three hops.
- `app/actions/studio-editor.ts:41` and `:408` — the publish action reads the slug
  before the save and records the move when it changed.
- `app/(site)/blog/[slug]/page.tsx:24` — a slug with no post asks where it went
  and answers `permanentRedirect` (308).
- `docs/sql/studio-52.sql:83` — `studio_slug_redirects`, unique `from_slug`,
  cascade on post delete, a check that a slug cannot point at itself.
- Tests: `tests/studio/slug-redirects.test.ts` (5).
- Driven: `/blog/old-solo-leveling` answered 308 to the live slug, the live slug
  still 200, an unknown slug still 404.

### 3.5 The review screen shows what will block, and how it will look

- `app/(admin)/admin/submissions/[id]/page.tsx:120` — the guardrails, recomputed
  on the server from the submission's own content with `role: "admin"`, so the
  reviewer never trusts the client's copy or an older build.
- The same page renders the share preview for the slug the post will actually
  have.
- Driven at 1280 on submission 1: "Guardrails (5 blocking)" with the title,
  excerpt, category and word-count findings, plus the share preview warning that
  there is no excerpt.

### 3.6 Readability and SEO checks

These already existed and were extended, not rebuilt:
`lib/studio/checks/index.ts:405` and the rules above it — title and excerpt
length, category, tags, cover host, alt and credit on the cover and on every
inline image, empty/duplicate/skipped headings, all-caps ratio, external links,
news citations, Flesch reading ease, sentence and paragraph length, filler words,
passive voice, excerpt overlap with the body, meta description length.

---

## 6. Old posts

Posts written before the studio have `content_json IS NULL` and render through
the original markdown path (`app/(site)/blog/[slug]/page.tsx:350`). The reader
gained no editor JavaScript (measured above). `scripts/dev-db/compare-old-post.mjs`
renders the same post through both pipelines and compares them; it was run after
the lightbox change and the prose matched.

---

## 7. Not done and why

1. **The link cron is not scheduled.** `app/api/cron/link-check/route.ts:86`
   exists and works when called with the secret, but this repository has no
   scheduler config (there is no `vercel.json`, `render.yaml` or workflow that
   lists the existing `/api/cron/*` routes either; they are scheduled in the
   host's dashboard). It needs one line there: daily,
   `Authorization: Bearer $CRON_SECRET`. Guessing a config file the host does not
   read would look done and do nothing.
2. **`setMediaAssetText` has no screen.** The function and its test exist
   (`lib/studio/media-assets.ts`), but nothing calls it: alt text and credit
   belong to the article that uses the image, and editing them in the library
   would not change a published document. Wiring a screen that edits the wrong
   copy is worse than leaving it for a "reuse this image" flow.
3. **Slug redirects have no admin list.** `listSlugRedirects` exists and is
   tested; no page shows it. A redirect is currently only visible by querying the
   table.
4. **The link results are not on the review screen.** The editor can check links
   and the cron records them, but the reviewer sees guardrails and the share
   preview only. Showing the last sweep on the review page needs a query the cron
   does not yet write in a form worth reading (it stores per-URL rows, not a
   per-article verdict).
5. **The media library is read-only.** No delete, no reuse picker, no filtering
   by contributor beyond the 120 newest.
6. **The image importer was not driven in a browser against a real remote image.**
   Its rules are unit-tested with `fetch` injected
   (the pure helpers in `lib/studio/import-image.ts`) and the route answers correctly, but the
   sandbox has no reliable outbound image host to paste from, so the end-to-end
   paste-a-URL path is unverified.
7. **`/admin/articles/<id>/edit` answers 307 for a contributor session.** Expected
   (it is admin-only), recorded here so the route smoke table is not read as a
   failure.

---

## 8. What an operator has to do

1. Run `docs/sql/studio-52.sql` (idempotent; run it twice if you like).
2. Schedule `/api/cron/link-check` daily with `Authorization: Bearer $CRON_SECRET`.
3. Nothing else: no new environment variables, no new dependency, no change to
   the homepage hero, the player, episodes, push, newsletter sending or
   announcements.
