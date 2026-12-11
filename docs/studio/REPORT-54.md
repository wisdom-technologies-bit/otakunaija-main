# Prompt 54, Stage 4 — report

Branch `reader-54`, cut from `main` after `entities-53` merged. One commit per
numbered part.

| Part | Commit | Subject |
| --- | --- | --- |
| 0 | `6822120` | REPORT-53 statuses corrected |
| 1 | `03d7851` | handbook editor, review comments, broadcast email, preview modes, SEO, shortcuts, mentions |
| 2 | `ec2be51` | reader page ISR, planned ads, live rail, reader tools, print sheet |

Verification used for every part: `npx tsc --noEmit`, the full suite with
`.env.local` sourced, a real `next build`, `next start`, and Playwright driving
every changed screen against the local Postgres harness in `scripts/dev-db/`.

**Push status: not pushed.** `git push origin reader-54` fails in this sandbox
with `fatal: could not read Username for 'https://github.com': No such device or
address`. No credential helper, and `GITHUB_TOKEN` / `GH_TOKEN` / `GIT_TOKEN` are
all empty. Both commits exist locally on `reader-54`; the owner needs to supply
credentials or push from their own machine.

## Pre-existing failures (unchanged, not caused by this work)

- `tsc --noEmit`: 3 errors — `app/(admin)/admin/anilist-backfill/page.tsx`,
  `components/poll-detail-client.tsx`, `components/ui/chart.tsx`.
- `lib/news/rewrite.test.ts`: 3 failing tests (`findVerbatimOverlap` ×2,
  `rewriteArticle` retry).

---

## Part 1

| Item | Where | Status |
| --- | --- | --- |
| 1.1 Handbook stored as rows, admin editor, public copy | `lib/contributors/handbook.ts`, `app/(admin)/admin/studio/handbook/[slug]/page.tsx`, `app/(site)/contributors/handbook/[slug]/page.tsx` | done-browser-verified |
| 1.1 Writer-facing copy in the dashboard shell | `app/(studio)/contributor/(dashboard)/help/page.tsx:39` | done-browser-verified |
| 1.2 Inline review comments on a selection | `components/studio/review/`, `app/actions/submission-comments.ts`, `app/(admin)/admin/submissions/[id]/page.tsx` | done-browser-verified (comment created and resolved; `resolved_at` set in Postgres) |
| 1.3 Broadcast email to writers | `lib/contributors/broadcast-email.ts`, `lib/contributors/broadcasts.ts`, `docs/sql/reader-54.sql` | partly — queue and log tables plus the delivery select are built and the admin page renders; no mail transport was driven end to end |
| 1.4 Preview modes | `components/studio/editor/studio-editor.tsx` | done-browser-verified |
| 1.5 SEO title/description override, slug check | `lib/post-meta.ts:38`, `app/api/studio/slug-check/route.ts` | done-browser-verified (metadata renders); slug check unit only |
| 1.6 Shortcut sheet on `?` | `lib/studio/shortcuts.ts`, `components/studio/editor/studio-editor.tsx:305` | done-browser-verified (22 rows, opens only at an empty block start) |
| 1.7 Mention round trip | `lib/studio/mentions.ts`, `lib/entities/queries.ts` | done-browser-verified |
| 1.8 Onboarding tour, replayable | `components/studio/onboarding-tour.tsx` | done-browser-verified (shown on a new account, skipped, replayed from help) |

## Part 2

| Item | Where | Status |
| --- | --- | --- |
| 2.1 Reader page served from cache, revalidated on publish and edit | `app/(site)/blog/[slug]/page.tsx:57`, `app/actions/studio-editor.ts:383` | done-browser-verified (`s-maxage=300, stale-while-revalidate`) |
| 2.1 A cold database at build time does not fail the deploy | `app/(site)/blog/[slug]/page.tsx:55` | done-unit-only |
| 2.2 Rail: current section, copy-link per heading, collapsed mobile block that names the section | `components/studio/render/article-toc.tsx` | done-browser-verified |
| 2.3 Reading progress measures the article, not the page; real progressbar; "min left" | `components/studio/render/reading-progress.tsx` | done-browser-verified (0 → 100 across the article) |
| 2.4 In-article ad slots planned from the document | `lib/studio/ad-placement.ts:68`, `app/(site)/blog/[slug]/page.tsx:137` | done-browser-verified (2 slots on a 700-word article, none under a heading) |
| 2.5 Reader tools: share, text size, print | `components/studio/render/reader-tools.tsx` | done-browser-verified (`data-reader-scale` flips, prose grows) |
| 2.6 Share-on-select with a text fragment | `components/blog/share-on-select.tsx`, `lib/studio/text-fragment.ts:44` | done-browser-verified (clipboard received `#:~:text=…`) |
| 2.7 Skip link, one h1, landmarks | `app/(site)/blog/[slug]/page.tsx:243` | done-browser-verified (first Tab reaches it) |
| 2.8 Speculation rules (hover prerender of article links) | `app/(site)/blog/[slug]/page.tsx:259` | done-browser-verified (script present, valid rule) |
| 2.9 Print stylesheet | `app/globals.css` (`@media print`) | done-browser-verified (rail and header hidden under print media) |
| 2.10 Legacy markdown and JSON posts both render; baseline diff | `scripts/dev-db/compare-old-post.mjs` | done-browser-verified — `solo-leveling…` 1468 bytes identical, `best-shonen…` 624 bytes identical |
| 2.11 `dateModified` is the real modification date | `app/(site)/blog/[slug]/page.tsx:203` | done-browser-verified |
| 2.12 Compare / ruby / sortable-table blocks | — | not done — the editor schema, renderer and markdown projection for these three blocks were not written in this pass |

## Parts 3 and 4

Not started. Part 3 (post updates correction log, error reports) and Part 4
(editorial workflow, publisher, scheduling and embargo, breaking-news mode,
archive/unpublish) still need building. The workflow portion of Part 4 is also
the section of the brief that arrived truncated ("design around t"), so the
remaining requirements for it have to be re-sent before it can be finished.

`docs/sql/reader-54.sql` (221 lines) already carries `handbook_pages`,
`handbook_feedback`, `submission_comments`, `broadcast_email_queue` and
`broadcast_email_log`. The rollback file and the PREPARE audit have not been run
yet.

## Owner action needed

1. Push `reader-54` (two commits) — the sandbox has no GitHub credentials.
2. Re-send the truncated tail of Part 4.
