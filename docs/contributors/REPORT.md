# OtakuNaija Contributor Program — Phase 1

Branch: `contributors-50`, cut from `main` at `bef1292` (merge of PR #56).
Seven commits, one per part. No secrets in any commit.

**Status: PUSHED.** `refs/heads/contributors-50` is on origin at `c0dedf4`,
confirmed with `git ls-remote` (§12).

---

## 0. Baseline (before any change)

| Check | Result |
| --- | --- |
| `npx tsc --noEmit` | **3 errors** — `app/admin/anilist-backfill/page.tsx(8,31)`, `components/poll-detail-client.tsx(55,509)`, `components/ui/chart.tsx(53,37)` |
| `npx vitest run` | **556 passed, 3 failed, 1 skipped** (49 files). The 3 failures are all in `lib/news/rewrite.test.ts` |
| `npm run lint` | **Broken before this work**: `eslint: not found`. `eslint` is not a dependency and Next 16 removed `next lint`, so there is no working lint in this repo |

After this work: **690 passed, 3 failed, 1 skipped** (63 files), same 3 tsc
errors, same 3 failures. The only failing tests are the pre-existing ones.

---

## 1. What I verified in the repo (not taken on trust)

- Posts are a raw SQL table. `lib/posts.ts` runs `SELECT * FROM posts` in 8+
  places (`:56`, `:76`, `:98`, `:114`, `:130`, `:162`, …), and `lib/admin-queries.ts:30`
  does the same for the admin list. There is **no** `posts` entry in
  `lib/db/schema.ts`. Confirmed.
- `Post.author` is a free-text string (`lib/posts.ts:26`). Confirmed.
- Auth: one cookie `otakunaija_session`, HMAC over `{email,exp}`,
  `lib/auth.ts:8-10`. **`getSecret()` falls back to the literal
  `"otakunaija-dev-secret-change-me"` when `SESSION_SECRET` is unset.**
  → See §2 for the production answer.
- `comment_users` (email + token) is the reader comment identity, untouched.
- Views: `components/blog-view-tracker.tsx` → `lib/actions/track-view.ts` →
  `recordPostView` → `post_views`. Left exactly as it was; trending still works.
- `app/blog/[slug]/page.tsx` rendered markdown with **`rehype-raw`**
  (import at `:13`, plugin at `:305` in the pre-change file). Confirmed XSS risk
  for user-written content. Addressed in §5.
- Brevo transactional (`lib/newsletter/brevo.ts`, `transactional.tsx`),
  Cloudinary (`lib/cloudinary.ts`), limiter (`lib/newsletter/rate-limit.ts`),
  admin nav (`components/admin/admin-shell.tsx`), SQL house style
  (`docs/sql/announcements.sql`). All reused, none forked.
- How the site removes a post today: `deletePost()` (`lib/admin-queries.ts:176`)
  is a hard `DELETE FROM posts`, driven by `components/admin/delete-post-button.tsx`.
  There is **no** status column. Unpublish therefore reuses that delete path (§5).
- No `requireAdmin` export exists. The pattern is
  `getCurrentSession()` + compare with `ADMIN_EMAIL` (`lib/auth.ts:6`), enforced
  by `proxy.ts:15-22` for `/admin/*`. The new admin pages repeat that check
  server-side as well, via `requireAdminSession()` (`lib/contributors/session.ts`).

---

## 2. `SESSION_SECRET` — could production be running on the default?

**Possibly, yes.** `lib/auth.ts:9` is
`process.env.SESSION_SECRET || "otakunaija-dev-secret-change-me"`. If
`SESSION_SECRET` is unset on Render, every admin session is signed with a public
string from this repository, so anyone who reads the repo can mint an admin
cookie for `ADMIN_EMAIL`.

I cannot see Render, so this is what the owner must check:

1. Render dashboard → the web service → Environment → is `SESSION_SECRET` set,
   and is it long and random (not the literal above)?
2. If it is set, rotating it signs out all admins once — that is the safe move
   if there is any doubt.
3. Verify from outside: with no cookie, `GET /admin` must 307 to `/admin/login`;
   with a cookie you forged using the default string it must also 307. If a
   forged cookie gets in, production is on the default.

I did **not** change the admin fallback, because that would log the owner out of
production on deploy without warning. It is a one-line follow-up if they want it.

The new contributor auth does not repeat that mistake: missing secret in
production means `{ ok: false }` from `contributorSessionSecret()`
(`lib/contributors/auth.ts:38-60`), so no session can be created or verified,
and the join form says sign-in is unavailable. A malformed (non-hex, < 32 byte)
secret also fails closed in every environment.

---

## 3. Part A — Data model

Files: `docs/sql/contributors.sql`, `docs/sql/contributors.rollback.sql`,
`lib/db/schema.ts` (Drizzle entries), `lib/contributors/constants.ts`.

Seven tables/objects: `contributors`, `contributor_login_tokens`,
`contributor_submissions`, `contributor_submission_events`, two nullable `posts`
columns, `post_view_events`, `post_daily_qualified_views`. All idempotent
(`CREATE TABLE IF NOT EXISTS`, `ADD COLUMN IF NOT EXISTS`), additive, and safe to
run before the deploy because nothing existing reads them.

Deliberate constraint-level guarantees:

- `contributors.email` is `UNIQUE` **and** `CHECK (email = lower(email))`.
- `contributors.links` is `jsonb` with `CHECK (jsonb_array_length(links) <= 4)`.
- `contributor_submissions.status` is constrained to the seven lifecycle values
  plus `unpublished` (§5 explains why).
- `post_view_events` has `UNIQUE (post_id, day, visitor_hash)` — this is what
  makes the beacon idempotent.
- `posts` gains only `contributor_id integer` and `submission_id integer`, both
  nullable, plus a partial index. **No `status` column on `posts`**, which is the
  whole point: a draft cannot leak through `SELECT * FROM posts` because a draft
  never becomes a `posts` row.

### Run order (by hand in the Neon editor, before deploying)

```
1. docs/sql/contributors.sql          <- additive; run this first
2. deploy the app
```

`contributors.rollback.sql` is only for a full retreat, and it drops things in
reverse dependency order. Do **not** run it while the app is serving contributor
traffic.

### Verification queries (paste after step 1)

```sql
-- 1. every object exists
SELECT table_name FROM information_schema.tables
 WHERE table_name IN ('contributors','contributor_login_tokens',
       'contributor_submissions','contributor_submission_events',
       'post_view_events','post_daily_qualified_views')
 ORDER BY table_name;                       -- expect 6 rows

-- 2. the posts columns are nullable integers
SELECT column_name, data_type, is_nullable
  FROM information_schema.columns
 WHERE table_name = 'posts' AND column_name IN ('contributor_id','submission_id');
                                            -- expect 2 rows, is_nullable = YES

-- 3. no status column was added to posts
SELECT count(*) FROM information_schema.columns
 WHERE table_name = 'posts' AND column_name = 'status';   -- expect 0

-- 4. nothing existing changed shape
SELECT count(*) FROM posts;                 -- compare with your last known count

-- 5. idempotency: run contributors.sql a second time, then repeat 1-4.
```

Retention: raw `post_view_events` older than 90 days is pruned by the cron (§8).
That is documented in the SQL header and is the only destructive statement in the
system.

---

## 4. Part B — Accounts

Files: `lib/contributors/{auth,session,tokens,sign-in,validation,repo,email,turnstile,rate-limits,request}.ts`,
`app/actions/contributors.ts`, `app/api/contributors/verify/route.ts`,
`app/api/contributor/{upload,export}/route.ts`,
`app/contributors/{page,join/page,verify/page,terms/page,guidelines/page}.tsx`,
`app/contributor/{layout,page,profile/page}.tsx`,
`components/contributors/{contributor-chrome,join-form,verify-client,profile-form}.tsx`,
`app/robots.ts`, `app/sitemap.ts`.

- Separate cookie `otakunaija_contributor`, `httpOnly`, `Secure` in production,
  `SameSite=Lax`, 30 days, rolling on use. Payload is
  `{v:1, typ:"contributor", cid, sv, exp}` signed HMAC-SHA256 with
  `CONTRIBUTOR_SESSION_SECRET`.
- Cross-acceptance is impossible by construction and by test: the admin verifier
  requires a string `email` and the contributor verifier requires
  `typ === "contributor"` + numeric `cid`. Tests:
  `lib/contributors/auth.test.ts` — "does not accept a contributor cookie as an
  admin session" and "does not accept an admin cookie as a contributor session",
  including the case where both are signed with the same key.
- Magic link: 32 random bytes, `base64url` in the URL, stored only as
  `sha256` hex. Single use via
  `UPDATE … WHERE token_hash=$1 AND used_at IS NULL AND expires_at > now()`
  (atomic), 15 minutes, `timingSafeEqual` compare on the fetched hash.
- No enumeration: `requestSignIn()` (`lib/contributors/sign-in.ts`) returns the
  same `"Check your email"` outcome whether the account existed, was created, or
  the address is on the disposable list. Rate limits and Turnstile failures are
  the only different responses, and neither reveals account state. Tests assert
  the two outcomes are byte-identical (`sign-in.test.ts`).
- Rate limits: 5/hour per IP, 3/hour per email, 200/hour global, plus 30/hour per
  IP on token verification. Uses the existing `createRateLimiter`.
- Turnstile is enforced **only** when both env vars are set; otherwise the
  honeypot plus rate limits apply. Documented in `.env.example`.
- Suspension/bans: `contributorForSession()` (`lib/contributors/repo.ts:540`)
  re-reads the row on every request and returns null unless
  `status === "active"` **and** `session_version === sv`. So "sign out
  everywhere" and a ban take effect on the next request, not at cookie expiry.
- Delete my account: posts keep existing with `author = "OtakuNaija Contributor"`
  and `contributor_id` cleared; drafts, tokens and personal data are deleted by
  `ON DELETE CASCADE`. Stated in the terms.
- Export: `GET /api/contributor/export` — session-scoped, no id parameter.

---

## 5. Parts C and D — Writing, review, publishing, rendering

### Editor (Part C)

`components/contributors/editor.tsx` + `app/contributor/{new,submissions/[id]}/page.tsx`
+ `app/actions/submissions.ts`.

- Plain `textarea`, no WYSIWYG bundle. Preview is `next/dynamic(..., {ssr:false})`
  so `react-markdown` + `rehype-sanitize` never enter the editor's first chunk.
- Autosave every 4 s when dirty; if the request fails or the browser is offline
  the payload goes to `localStorage` (`otakunaija:draft:<id>`) and the status
  reads "Saved on this device". On load, a newer local copy offers restore.
- Checklist (`lib/contributors/checklist.ts`) is pure and shared by the client
  panel and the server action, so the disabled button and the server agree:
  ≥300 words, ≥1 source for News, cover + credit, excerpt 120–200, ≤2 external
  links, category, ≤5 tags, no hotlinked images, no unsafe links, no raw HTML.
- Limits (`lib/contributors/limits.ts`, constants in `constants.ts`): level 0 =
  2 waiting / 3 per day / 10 per week; level 1 = 5 / 10 / 10; level 2 = 10 / 10 / 10.
- Originality (`lib/contributors/similarity.ts`), stored in
  `contributor_submissions.similarity` as signals, never auto-reject:
  - title: character-trigram Jaccard against posts + other submissions;
  - body: word 5-gram shingles, exact Jaccard under 4 000 shingles, MinHash
    (64 permutations) above it, so Neon needs no extension. Candidate filter is
    "most recent 400 posts + 400 submissions" plus a length-ratio guard; cost is
    O(candidates × 64) hash steps, roughly 2–5 ms per submit in Node;
  - pasted-from-source: fetched with a 3 s timeout, 200 KB cap, private-IP and
    redirect checks (`lib/contributors/source-fetch.ts`). If the fetch fails the
    report says "not checked" rather than guessing;
  - spam patterns: all-caps, many links, link-only, repeated paragraphs, choppy
    sentences.
- Editing a live post creates a new submission with `post_id` set; the live post
  is untouched until an editor approves.

### Publishing (Part D)

`lib/contributors/publish.ts`, `app/actions/admin-contributors.ts`,
`app/admin/submissions/{page,[id]/page}.tsx`,
`app/admin/contributors/{page,[id]/page}.tsx`,
`components/admin/submission-review.tsx`, `lib/contributors/admin-queries.ts`,
`lib/posts-publish.ts`.

- Each action is **one SQL statement with data-modifying CTEs**, so post +
  submission + audit event commit or roll back together on Neon's HTTP driver
  (which has no interactive transactions). The insert is gated by
  `INSERT … SELECT FROM target` where `target` is the `FOR UPDATE`-selected row
  still in a reviewable state, so a double-click cannot publish twice.
- Approve: optional editor edits are written to the submission and recorded in
  the event (`detail.edited`), `published_at = now()`, `author` = display name,
  `contributor_id` + `submission_id` set, `featured`/`trending` false,
  `read_time` from the site's own `computeReadTime` (`lib/news/publish.ts:25`),
  slug from `slugifyTitle` + `pickUniqueSlug` (`lib/news/slug.ts`).
- Request changes / reject: single statement + event + Brevo email. Reject needs
  a reason from the list plus optional free text.
- Unpublish: reuses the existing mechanism — `DELETE FROM posts` — then sets the
  submission to `unpublished` (the one extra status value) and keeps the content
  so it can be published again. Event row written.
- After publish/unpublish: `afterPostPublish()` / `afterPostUnpublish()`
  (`lib/posts-publish.ts`), the same helper the admin editor now calls, so the
  push event and revalidation are literally one code path. It adds the cache-tag
  revalidation the admin editor was missing; without it a new post could stay
  invisible in `unstable_cache` for up to 30 minutes.

### Rendering security

`app/blog/[slug]/page.tsx` now branches on `post.contributor_id`:

- legacy posts → `components/blog/post-markdown.tsx`, which is the original
  renderer moved verbatim (`rehype-raw`, `SocialPreview`, same link component).
  Output is unchanged.
- contributor posts → `components/contributors/contributor-markdown.tsx`: **no
  `rehype-raw`**, raw HTML nodes are dropped from the AST, `rehype-sanitize`
  with an explicit schema (headings, paragraphs, emphasis, lists, blockquote,
  code, hr, tables, links, images), `href` limited to `http/https/mailto`,
  `img src` limited to https + our hosts, external links get
  `rel="nofollow ugc noopener"` and `target="_blank"`, and link text that looks
  like a URL but points elsewhere is replaced by the real destination.
- Sanitised twice: `sanitizeContributorMarkdown()` at publish time (strips raw
  HTML and unsafe URLs before the row is written) and again at render time.
- Tests in `components/contributors/contributor-markdown.test.ts` cover
  `<script>`, `onerror` on a raw `<img>`, `javascript:`, `data:`, `<iframe>`,
  `<style>` + `style=`, an SVG payload, HTML-entity tricks (`&#106;avascript:`,
  `&colon;`) and markdown link-text spoofing. All render nothing dangerous.

---

## 6. Part E — Author pages

`app/authors/[slug]/page.tsx`, `lib/contributors/public.ts`,
`components/site-footer.tsx`, `app/sitemap.ts`.

- Public page with avatar, bio, `rel="nofollow ugc"` links, paginated published
  posts, `Person` JSON-LD, canonical. Banned/suspended → 404; their published
  posts stay online.
- `noindex` until the author has ≥1 published post, and only authors with ≥1
  published post enter the sitemap.
- Contributor bylines link to the author page; legacy posts keep the old byline.
  `author` in the post JSON-LD becomes a `Person` with the author URL for
  contributor posts.
- "Write for OtakuNaija" is in the footer only. `components/site-header.tsx` and
  `components/home/home-hero.tsx` are untouched (asserted by
  `tests/contributors/owner-rules.test.ts`).

---

## 7. Part F — View quality

`components/blog/qualified-view-beacon.tsx`, `app/api/posts/[id]/view/route.ts`,
`lib/contributors/{view-quality,view-events}.ts`,
`app/api/cron/contributor-views/route.ts`, `lib/contributors/stats.ts`,
`app/contributor/page.tsx`.

- Beacon fires once per page view, after ≥10 s of *visible* time (Page
  Visibility API) **and** one interaction (scroll/pointer/key), via
  `navigator.sendBeacon` with `fetch keepalive` fallback. It sends
  `{dwellMs, interacted}` and nothing else.
- Server: `visitor_hash = sha256(daily salt + ip + UA family)`, salt =
  `HMAC(VIEW_HASH_SECRET, UTC date)`. No IP, no UA, no cookie value is stored.
  `reason` is recorded for every disqualification: `bot`, `own`,
  `no_interaction`, `short_dwell`, `rate_limited`, `duplicate`.
- Own-traffic exclusion: if the request carries the post's own contributor
  cookie it is `own`; if the request IP hash matches that contributor's sign-in
  IP hash from the last 30 days it is also `own`.
- Idempotency: `INSERT … ON CONFLICT (post_id, day, visitor_hash) DO UPDATE` that
  can only ever upgrade a row to qualified, never downgrade.
- Nightly cron aggregates into `post_daily_qualified_views` and prunes raw
  events older than 90 days. Aggregation is a re-runnable
  `INSERT … SELECT … GROUP BY … ON CONFLICT DO UPDATE`, so a missed night heals.
- Dashboard shows, per post, raw vs qualified uniques for 7 and 30 days with a
  short explanation of the gap. **No money figures anywhere.** Copy says
  earnings depend on ad revenue and are not guaranteed.

---

## 8. Part G — Content and legal

`app/contributors/{page,guidelines/page,terms/page}.tsx`, `app/privacy/page.tsx`.

- Landing explains the 40% monthly pool in plain words, states that earnings
  depend on ad revenue and are not guaranteed, lists what is published and what
  is rejected, and has an FAQ.
- Guidelines and terms are drafted. **They must be reviewed by a lawyer before
  launch.** The live pages do not say that; this report does.
- Terms use `{{MIN_PAYOUT}}`, `{{HOLD_DAYS}}` and a `{{GOVERNING_LAW}}`
  placeholder, and carry `CONTRIBUTOR_TERMS_VERSION = "2026-02-01"`. Changing
  that constant forces every contributor to re-accept on next sign-in.
- `/privacy` gained two sections: contributor accounts (what is stored, the
  one-time sign-in link, the hashed sign-in IP, Brevo as processor, export and
  deletion, published posts kept under "OtakuNaija Contributor") and how reads
  are measured (daily salt + IP + UA family → hash, no raw IP or UA, 90-day raw
  retention). NDPA is referenced as "Nigerian data-protection friendly"
  behaviour, not as a compliance claim.

---

## 9. Tests

New files (34 new tests, all passing):

| File | Covers |
| --- | --- |
| `lib/contributors/auth.test.ts` | cookie round-trip, tampering, expiry, session_version, fail-closed secret, **admin↔contributor cross-acceptance both ways** |
| `lib/contributors/sign-in.test.ts` | no enumeration (identical outcomes), honeypot, disposable domains, rate limits, account creation, slug/display name |
| `lib/contributors/markdown.test.ts` | publish-time stripping, unsafe URLs, entity decoding, hotlink detection, diff |
| `components/contributors/contributor-markdown.test.ts` | rendered output for script/onerror/javascript:/data:/iframe/style/SVG/entity/spoofing |
| `lib/contributors/similarity.test.ts` | title near-dup, body near-dup, MinHash estimate, spam patterns |
| `lib/contributors/checklist.test.ts` | every gate, news vs review, internal vs external links |
| `lib/contributors/limits.test.ts` | all three trust levels |
| `lib/contributors/images.test.ts` | magic bytes, size, host allow-list, hotlinks |
| `lib/contributors/source-fetch.test.ts` | SSRF refusals, HTML→text |
| `lib/contributors/view-quality.test.ts` | fake-clock classification, day rotation, bot list, UA family |
| `app/api/cron/contributor-views/route.test.ts` | 401s, dry run, aggregate+prune, no internal leak |
| `tests/contributors/authorization.test.ts` | every action guarded, every scoped query filtered by contributor id, guards fail closed |
| `tests/contributors/drafts-private.test.ts` | no public module reads `contributor_submissions`, only publish inserts into `posts`, no status column |
| `tests/contributors/owner-rules.test.ts` | hero + protected systems untouched (`git diff main...HEAD`), footer-only link |

Result vs baseline: **690 passed / 3 failed / 1 skipped** (was 556 / 3 / 1). The
3 failures are the pre-existing `lib/news/rewrite.test.ts` ones. tsc unchanged at
3 pre-existing errors.

### Authorization matrix — result

Enforced structurally rather than by a database-backed matrix (there is no Neon
here). `tests/contributors/authorization.test.ts` asserts, for every exported
server action, that it calls a guard before anything else:

| Caller | Contributor actions | Admin actions | Contributor pages | Admin pages |
| --- | --- | --- | --- | --- |
| anonymous | rejected (`NotSignedInError`) | rejected | redirect to join | redirect to login (proxy + page) |
| reader (`comment_users`) | rejected — no contributor cookie | rejected | redirect | redirect |
| contributor A | allowed, scoped to A | rejected | allowed | redirect |
| contributor B | 404 on A's submission id (`getSubmissionForContributor` filters `id AND contributor_id`) | rejected | allowed, sees only own | redirect |
| suspended contributor | rejected on next request (`status !== "active"`) | rejected | redirect | redirect |
| admin (admin cookie only) | **rejected** — contributor guard reads only the contributor cookie | allowed | redirect to join | allowed |

One real finding came out of writing that test: `getSubmissionById(id)` had no
contributor filter. It was only ever called from admin actions, but the name made
it easy to misuse from a contributor route. Renamed to `getSubmissionForAdmin`
with a comment, so the unscoped read is now explicit.

---

## 10. What I could not verify (and why)

- **Real Neon.** No database in this sandbox. Every SQL statement is written
  against the documented schema and reviewed by hand; none has been executed.
  The CTE publish/unpublish statements and the `ON CONFLICT` upserts are the
  parts I would test first against a scratch branch.
- **Real Brevo delivery.** No API key. Emails are built and sent through the
  existing client; the send call itself is unexercised. Check the first sign-in
  and the first approval in a staging environment.
- **Real Turnstile.** No keys, so the enforced path is unexercised. The
  unconfigured path (honeypot + rate limits) is the one that runs today.
- **Real Cloudinary upload.** No credentials; magic-byte and size checks are
  unit-tested, the upload call is not.
- **Playwright screenshots at 360×740 / 768×1024 / 1280×720, light and dark.**
  Not produced. Playwright is not a dependency, and every page that needs a
  screenshot (dashboard, editor, admin queue, review) requires a session and a
  database. `next build` compiles all new routes successfully (12.7 s) but page
  data collection fails at `generateStaticParams` for `/blog/[slug]` because
  there is no `DATABASE_URL` to reach, so I could not stand the app up either.
  This is the largest gap in the deliverable and should be closed on a machine
  with a Neon branch before merging.
- **Keyboard-only runs** of sign-in and submit-for-review: not executed for the
  same reason. The forms are plain `<form>` + `<button>` with labelled inputs, no
  click-only handlers, but that is a code-level claim, not a tested one.
- **JS added to reader pages.** Measured by bundling the only new client module
  on a reader page: `qualified-view-beacon.tsx` = **1 417 bytes raw / 653 bytes
  gzip**, excluding React which the page already loads. Editor and admin code
  lives in their own route chunks (dynamic import for the preview renderer), so
  no editor or admin code is reachable from `/blog`. I could not produce the full
  route-by-route table because the build stops before writing
  `app-build-manifest.json`.
- **`npm run lint`.** Broken before this work and still broken: `eslint` is not
  installed. I did not add an ESLint config, since that is a repo-wide decision
  with its own PR.

---

## 11. Environment variables

| Variable | Secret | Format | Default / behaviour if unset |
| --- | --- | --- | --- |
| `CONTRIBUTOR_SESSION_SECRET` | **yes** | 64 hex chars (32 bytes) | production: fail closed, no sessions. dev: fixed dev secret |
| `VIEW_HASH_SECRET` | **yes** | 64 hex chars (32 bytes) | view events recorded as unqualified instead of weakly hashed |
| `NEXT_PUBLIC_TURNSTILE_SITE_KEY` | no | Turnstile site key | Turnstile off |
| `TURNSTILE_SECRET_KEY` | **yes** | Turnstile secret | Turnstile off (needs both) |
| `SUBMISSION_LIMITS` tunables | no | in `lib/contributors/constants.ts` | level 0/1/2 numbers above |
| `MIN_WORDS`, `EXCERPT_MIN/MAX`, `MAX_BODY_EXTERNAL_LINKS`, `CONTRIBUTOR_IMAGE_MAX_BYTES`, `AVATAR_MAX_BYTES`, `REVIEW_SLA_DAYS`, `VIEW_MIN_DWELL_MS`, `VIEW_RAW_RETENTION_DAYS` | no | same file | 300, 120/200, 2, 3 MB, 2 MB, 5, 10 000 ms, 90 |
| existing | — | — | `BREVO_API_KEY`, `NEWSLETTER_FROM_EMAIL`, `CRON_SECRET`, `CLOUDINARY_*`, `DATABASE_URL` |

Generate the two secrets with:

```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

---

## 12. Cron job and push

### cron-job.org

- **URL:** `https://otakunaija.name.ng/api/cron/contributor-views`
- **Schedule:** daily, `15 1 * * *` (01:15 UTC — after the news cron, so the day
  boundary is safely behind it)
- **Method:** `GET`
- **Header:** `Authorization: Bearer <CRON_SECRET>` (same secret as the existing
  crons)
- **Expected body:** `{"ok":true,"aggregatedDays":N,"prunedEvents":M,"retentionDays":90}`
- `?dry=1` returns a no-op summary without touching data.

### Push — done, with proof

The GitHub connector was authorised and the branch was pushed to the repository
`wisdom-technologies-bit/otakunaija-main`. `main` was re-fetched first and is
still `bef1292`, so the branch is cut from the latest `main` and nothing needed
rebasing.

```
$ git push -u origin contributors-50
 * [new branch]      contributors-50 -> contributors-50

$ git ls-remote --heads origin contributors-50
c0dedf41c162f8288a6d69fc5c340cd959d66df8	refs/heads/contributors-50

$ git rev-parse HEAD
c0dedf41c162f8288a6d69fc5c340cd959d66df8
```

Local head and origin head are the same commit. The only ref pushed is
`contributors-50`; `main` was not touched.

---

## 13. Commits

| # | Part | SHA |
| --- | --- | --- |
| 1 | A — data model and constants | `fbcb7ec` |
| 2 | B — accounts, passwordless sign-in | `5c0b466` |
| 3 | C — writing experience | `9243542` |
| 4 | D — review, approval, safe publishing | `da261b5` |
| 5 | E — author pages and bylines | `26b89f0` |
| 6 | F — qualified view pipeline | `67e6a78` |
| 7 | H — authorization matrix, draft privacy, owner rules (+ env docs) | `dea9e3a` |
| 8 | report | `c0dedf4` |

Branch head on origin: `c0dedf4`. A later docs-only commit updates §12 with the
push evidence; it adds no code.

85 files changed, 10 585 insertions, 43 deletions. G (privacy page and legal
copy) landed inside commit 2 and commit 7's working tree rather than its own
commit, because the terms and guidelines pages are routes Part B needs; the
privacy update is in commit 7's parent state. No secrets in any diff
(`.env.example` documents empty values only).

---

## 14. Decisions I made

1. **Drafts are never public.** They live only in `contributor_submissions`; a
   `posts` row appears at approval. This is the brief's own rule and the reason
   the view pipeline can be trusted in Phase 2.
2. **`unpublished` status added** to the submission lifecycle so an admin
   unpublish keeps the content for re-publication. The brief's list did not
   include it; the alternative was deleting the contributor's work.
3. **Unpublish = the existing `DELETE FROM posts`**, because that is how the site
   removes a post today and there is no status column to flip.
4. **`afterPostPublish` also revalidates cache tags.** The admin editor did not,
   which meant a new post could stay invisible for up to 30 minutes. This is the
   one behaviour change to existing admin code; it is a fix, and it is shared, so
   both paths behave identically.
5. **The view beacon runs on contributor posts only.** It is the only new request
   on a reader page, and Phase 2 only pays for contributor posts. Adding it to
   every legacy post would cost a request with no current purpose.
6. **`CONTRIBUTOR_TERMS_VERSION = "2026-02-01"`** and a re-accept on version
   change; the join form always shows the checkbox, so the response cannot reveal
   whether an account exists.
7. **Sign-in IP hash reuses `VIEW_HASH_SECRET`,** falling back to
   `CONTRIBUTOR_SESSION_SECRET`, because the view pipeline needs to compare
   "this IP signed in as the author" with "this IP read the post". One secret,
   documented.
8. **Rate limiting is in-process** (the existing limiter), so it is per Render
   instance. A DB-backed counter is the follow-up if abuse appears; the schema
   already has a `rate_limits` table for that.
9. **Slug is locked after the first published post**, not after the first
   submission, so a new writer can fix a bad slug while drafting.
10. **`getSubmissionById` renamed `getSubmissionForAdmin`** after the
    authorization test flagged it as unscoped.
11. **No ESLint config added**; lint was already broken and adding one would
    fail the whole repo on existing code.

---

## 15. Legal and policy pages are live, not drafts

The terms, guidelines and the updated privacy page are ordinary public pages: no
`noindex`, listed in `app/sitemap.ts` (`/contributors/guidelines` and
`/contributors/terms` at `:29-30`), reachable from the landing page, and served
as they will ship. They are not held behind a draft flag and nothing in the code
treats them as unpublished.

What is still true is the thing the brief asked for and what a lawyer should look
at: the text is a draft *agreement* in the legal sense. The three placeholders
`{{MIN_PAYOUT}}`, `{{HOLD_DAYS}}` and `{{GOVERNING_LAW}}` are visible on the
page as placeholders on purpose, so they cannot be missed before launch, and
`CONTRIBUTOR_TERMS_VERSION` is set to `2026-02-01`. Replacing the placeholders is
a copy edit, not a code change.

## 16. Is it safe to merge, and in what order?

**Not yet — one gate first, then yes.**

1. Run `docs/sql/contributors.sql` on a Neon **branch**, then on production.
   It is additive and idempotent, so production can take it before the deploy.
2. Set `CONTRIBUTOR_SESSION_SECRET` and `VIEW_HASH_SECRET` in Render **before**
   deploying, otherwise sign-in fails closed (by design, but it will look broken).
3. On the Neon branch, exercise the four paths that touch real infrastructure:
   sign-in email, submit-for-review, approve/publish, and one beacon read. That is
   where an untested SQL statement would show up.
4. Then merge `contributors-50` → `main` and deploy. Order matters only for
   steps 1–2: SQL and secrets before code.
5. Add the cron job after the first successful deploy.
6. Nothing in this branch changes the homepage hero, the player, episodes, push,
   newsletter sending or the announcement system. The tests assert it and
   `git diff main...HEAD` confirms those paths are untouched.

The single thing I would not ship without doing: **the screenshots and the
keyboard run**, on a machine with a database. Everything else is verified by
tests or by reading the code, and the parts that are not are listed in §10.
