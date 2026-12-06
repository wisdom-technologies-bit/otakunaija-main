#!/usr/bin/env bash
# Starts the built app against the local database. Never used in production.
set -euo pipefail
: "${DATABASE_URL:?Set DATABASE_URL to a LOCAL postgres}"
MODE="${1:-start}"
if [ "$MODE" = "dev" ]; then
  exec pnpm dev
fi
exec pnpm start -- -p "${PORT:-3000}"
