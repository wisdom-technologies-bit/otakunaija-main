# Prompt 53 report — entities, mentions and the knowledge layer

Branch: `entities-53`, cut from `main` at `bfc6796` (PR #61, which merged
`studio-52` at `f8ab70f`). One commit per numbered part.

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
