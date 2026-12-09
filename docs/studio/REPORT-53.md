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
