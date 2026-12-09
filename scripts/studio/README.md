# Studio checks

Playwright scripts that drive the real studio in a real browser. Nothing here is
part of the app build; they exist so "it works" means a browser said so.

Every script reads the same three variables:

| Variable | Meaning |
| --- | --- |
| `STUDIO_TEST_BASE_URL` | Where the app is running, e.g. `http://127.0.0.1:3000`. |
| `STUDIO_TEST_TOKEN` | A contributor session token, so the editor opens signed in. |
| `STUDIO_TEST_DRAFT` | The article id the script is allowed to edit. Use a draft. |

Start the local stack first (`scripts/dev-db/setup.sh`, then `next start`), then:

```bash
export STUDIO_TEST_BASE_URL=http://127.0.0.1:3000
export STUDIO_TEST_TOKEN=...      # never commit this
export STUDIO_TEST_DRAFT=1

node scripts/studio/autosave-check.mjs   # 16 checks: debounce, snapshot, 409, tab lock, offline, beacon
node scripts/studio/paste-check.mjs      # smart paste and the image importer
node scripts/studio/outline-check.mjs    # outline reorder, at 1280 and at 360x740
```

Each script prints `PASS`/`FAIL` per check and a `n/N passed` line, and exits
non-zero on the first failure, so it is safe to use as a gate.

Two things these scripts assume, because they are true of the app:

- the draft they edit is disposable: they type into it and move its sections;
- a contributor token is enough. Admin-only pages are not covered here.

Screenshots land in `/tmp` and are not committed.
