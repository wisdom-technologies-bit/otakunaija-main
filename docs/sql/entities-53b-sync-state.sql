-- Where the entity jobs stopped.
--
-- Additive and idempotent. Optional: the sync reads and writes it inside a
-- try/catch, so a deploy that lands before this file runs simply starts every
-- sweep at page 1 (the old behaviour) instead of failing.
--
-- Why it exists: /api/cron/entities-sync used to fetch AniList's page 1..N on
-- every run, so a daily sweep re-read the same top records forever and the
-- entity table could never grow past pages * perPage. With a cursor, each run
-- continues where the last one stopped and wraps back to page 1 at the end of
-- the collection.
--
-- Run order: after docs/sql/entities-53.sql.
-- Rollback: docs/sql/entities-53b-sync-state-rollback.sql

CREATE TABLE IF NOT EXISTS entity_sync_state (
  kind       text PRIMARY KEY,
  -- A page number for a sweep, a row id for a backfill: the jobs own the
  -- meaning, this table only remembers it.
  cursor     bigint NOT NULL DEFAULT 0 CHECK (cursor >= 0),
  updated_at timestamptz NOT NULL DEFAULT now()
);
