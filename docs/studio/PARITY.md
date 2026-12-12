# Studio parity: contributor vs admin

Prompt 53, part 0B.1. One row per studio capability, with the file and line that
implements it for each role, at the time of the audit (commit `3af6bb2` +
the 0B changes). "Closed" means the gap was real and is fixed in this prompt;
"same" means both roles already had it; "shared gap" means NEITHER role had it
before this prompt and it is listed with what this prompt does about it.

The rule this audit exists for: an admin writing an article gets everything a
contributor gets, from the same component, plus the admin-only powers. There is
one editor (`components/studio/editor/studio-editor.tsx`); role differences are
capability flags in `lib/studio/capabilities.ts` and are re-checked on the
server in `app/actions/studio-editor.ts`.

| # | Capability | Contributor | Admin | Verdict |
| --- | --- | --- | --- | --- |
| 1 | Visual editor | `studio-editor.tsx:190` (`useEditor`) | same component | same |
| 2 | Source / markdown mode | `?classic=1` → `classic-contributor-editor.tsx:1` | `?classic=1` → `components/admin/post-editor.tsx` | same; the UI link to it was REMOVED in this prompt (0B.4) |
| 3 | Slash menu | `slash-menu.tsx:67`, wired `studio-editor.tsx:710` | same | same |
| 4 | Formatting toolbar | `studio-editor.tsx:1291` (`Toolbar`) | same | same |
| 5 | Outline, drag + keyboard reorder | `outline-panel.tsx:17`, `lib/studio/outline.ts` | same | same |
| 6 | Image upload: device, camera, drop, paste | `image-uploader.tsx:58`, `capture="environment"` at `:183` | same | same |
| 7 | "Insert from library" | absent | absent | shared gap → built in Part 1.3 (`components/studio/media/library-picker.tsx`) |
| 8 | Smart paste + safe image import | `lib/studio/smart-paste.ts:1`, `studio-editor.tsx:210` | same | same |
| 9 | Citations / footnotes | `schema.ts:131` (`Citation`), block in `blocks.ts:238` | same | same |
| 10 | Callout | `schema.ts:44`, `blocks.ts:130` | same | same |
| 11 | Spoiler block | `schema.ts:68`, `spoiler-reveal.tsx` | same | same; upgraded in Part 4.4 |
| 12 | Embed facade | `schema.ts:89`, `embed-facade.tsx` | same | same |
| 13 | Tables | `schema.ts:160`, `blocks.ts:222` | same | same |
| 14 | Tags chip input | `studio-editor.tsx:1226` (in `MetaFields`, contributor branch) | `admin-meta-panel.tsx:120` | same (different max: 5 vs 12, by design) |
| 15 | Read time: auto + override | `studio-editor.tsx:1233` (live "automatic would be N" + checkbox) | `admin-meta-panel.tsx:83` (a number; empty means automatic) | same capability, different hint. The admin field says "Empty means calculated from the words"; it does not show the live N because that panel does not receive the word count. Kept as is. |
| 16 | Excerpt | `studio-editor.tsx:1150` | same | same |
| 17 | Category | `studio-editor.tsx:1170` | same | same |
| 18 | Cover with alt + credit | `studio-editor.tsx:1171` (`ImageUploader kind="cover"`) | same | same |
| 19 | Sources list | absent (schema had it, no field) | absent | **shared gap, fixed** (`SourcesEditor`, `studio-editor.tsx:1062`) — a News article was blocked with no way to add the source the rule demands |
| 20 | SEO title / description | excerpt doubles as the description; `social-preview.tsx:13` | same | same (no separate SEO title field in either; see "Decisions") |
| 21 | Social previews | `social-preview.tsx:13`, rendered `studio-editor.tsx:1006` | same | same |
| 22 | Slug + redirect on rename | n/a (contributors do not own slugs) | `admin-meta-panel.tsx:47`, `lib/studio/slug-redirects.ts:30` | admin only, by design |
| 23 | Slug availability check | n/a | absent | shared gap → built in Part 1.2 (redirects screen) and the slug field's "shadows a live slug" banner |
| 24 | Checks tab (all rules + link checker) | `studio-editor.tsx:1357` | same component, but a blocking finding REFUSED the publish with no override | **closed**: admin sees blocking findings as overridable warnings with a recorded reason (`check-overrides.ts`, `studio-editor.tsx` override panel) |
| 25 | History tab (diff + restore) | `studio-editor.tsx:1507` | same | same |
| 26 | IndexedDB autosave, offline, conflict, cross-tab lock | `lib/studio/local-store.ts:65`, `conflict-dialog.tsx`, `use-tab-lock.ts:29` | same | same |
| 27 | Preview desktop / mobile, light / dark | single preview pane `studio-editor.tsx:944` | same | shared gap (see "Not done") |
| 28 | Focus mode | `studio-shell.tsx` chrome, `studio-editor.tsx:700` | same | same |
| 29 | Word count | `studio-editor.tsx:596` | same | same |
| 30 | Keyboard shortcuts | TipTap defaults + outline arrow keys (`outline-panel.tsx:113`) | same | same (no shortcut sheet in either; Part 6.1 handbook documents them) |
| 31 | Accessibility | labelled controls throughout; `aria-label` on the canvas `studio-editor.tsx:265` | same | same |
| 32 | Stage 3: mentions, infobox, timeline, comparison, entity picker, auto-suggest | absent | absent | built in Parts 3 and 4, capability-gated |
| 33 | Publish / unpublish / delete | n/a | `studio-editor.tsx` submit (`Publish`), `admin-meta-panel.tsx:150` (delete) | admin only; "unpublish" in this data model is delete (posts has no status column) — stated in the UI |
| 34 | Featured / trending / author byline / read time / slug | n/a | `admin-meta-panel.tsx:47-130` | admin only, by design |
| 35 | Series links, poll builder, publish date, push toggle, IndexNow toggle | n/a | absent | **nothing to port**: the classic form (`components/admin/post-editor.tsx`) never had these. Verified field by field: its inputs are title, excerpt, content, cover, category, slug, author, read time, tags, featured, trending. |
| 36 | News-automation prefill (`?newsId=`) | n/a | `app/(admin)/admin/posts/new/page.tsx:37` | same, unchanged |
| 37 | Reviewer mode: edit a contributor's submission in the studio, approve / request changes / reject from the top bar | n/a | review screen only (`app/(admin)/admin/submissions/[id]/page.tsx`) | **partly**: approve / request changes / reject already exist on the review screen and the studio is one click away for the resulting post; a true reviewer mode inside the studio is NOT done (see REPORT-53 "Not done") |

## Intentionally different

- **Tag maximum**: a contributor is limited to 5 (the article header fits five);
  an edited post allows 12. Both are server-enforced.
- **Slug, author, featured, trending, read-time override**: admin-only. A
  contributor cannot change the URL of a live article or choose its byline.
- **Blocking checks**: blocking for a contributor (no way past), overridable for
  an admin with a recorded reason. This is the one place where the same finding
  behaves differently, and it is the point of the owner's rule.

## Tests

`tests/studio-parity.test.ts` renders the capability table and asserts that the
two roles differ ONLY in the documented flags, and that the editor source has no
`classic` link left. See REPORT-53 for the run.

## Prompt 54 additions

| Capability | Admin | Contributor | Where |
| --- | --- | --- | --- |
| Corrections and update log | append, edit within ten minutes | reads the log on the article | `app/(admin)/admin/updates/page.tsx`, `components/blog/post-updates.tsx` |
| Error reports | queue, filter, mark accepted/rejected/duplicate | none | `app/(admin)/admin/reports/page.tsx` |
| Report an error | n/a | n/a (reader-facing) | `components/blog/report-error.tsx` |
| Handbook | edit, publish, read feedback | reads it at `/contributor/help` | `app/(admin)/admin/studio/handbook/page.tsx` |
| Inline review comments | comment, reply, resolve | read, reply | `components/admin/review-comments.tsx` |
| Broadcast email | choose dashboard only or dashboard + email | receives it | `app/(admin)/admin/studio/broadcasts/page.tsx` |
| Workflow transitions | all legal moves for the current state | submit, withdraw, reply to a change request | `components/admin/workflow-panel.tsx` |
| SEO title and description | edit, live slug check | edit, see the share preview | `app/(admin)/admin/submissions/[id]/page.tsx` |
| Preview modes | desktop/mobile, light/dark | none | `components/studio/preview-frame.tsx` |
