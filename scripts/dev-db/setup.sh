#!/usr/bin/env bash
# Local development database setup. Never run against production.
#
#   DATABASE_URL="postgres://user:pass@127.0.0.1:5432/otakunaija" ./scripts/dev-db/setup.sh
#
# Idempotent: every file it applies is additive and safe to run twice.
set -euo pipefail

: "${DATABASE_URL:?Set DATABASE_URL to a LOCAL postgres, e.g. postgres://otaku:otaku@127.0.0.1:5432/otakunaija}"

case "$DATABASE_URL" in
  *127.0.0.1*|*localhost*|*::1*) ;;
  *) echo "Refusing to run: DATABASE_URL does not point at a loopback host." >&2; exit 1 ;;
esac

PSQL=(psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -q)

echo "1/3 base schema (tables that predate docs/sql)"
"${PSQL[@]}" -f scripts/dev-db/base-schema.sql

echo "2/3 docs/sql in run order"
for file in \
  docs/sql/contributors.sql \
  docs/sql/newsletter.sql \
  docs/sql/news-automation.sql \
  docs/sql/announcements.sql \
  docs/sql/upcoming-anime.sql \
  docs/sql/series-upcoming-logos.sql \
  docs/sql/studio-51.sql \
  docs/sql/studio-52.sql \
  docs/sql/entities-53.sql \
  docs/sql/entities-53b-sync-state.sql \
  docs/sql/reader-54.sql
do
  if [ -f "$file" ]; then
    echo "    - $file"
    "${PSQL[@]}" -f "$file"
  fi
done

echo "3/3 seed"
"${PSQL[@]}" -f scripts/dev-db/seed.sql

echo "done. Tables:"
"${PSQL[@]}" -c "SELECT table_name FROM information_schema.tables WHERE table_schema='public' ORDER BY table_name" -t | head -40
