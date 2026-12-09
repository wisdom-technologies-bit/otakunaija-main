-- ===========================================================================
-- OtakuNaija studio — Prompt 53 (entities, mentions, the knowledge layer)
--
-- Additive and idempotent. Safe to run more than once, safe to run on a live
-- database, and the application keeps working before it is run: every read is
-- guarded (lib/studio/features.ts, lib/entities/features.ts) and the admin area
-- shows a "database update pending" notice instead of a 500.
--
-- Run order: top to bottom in one psql session, AFTER studio-52.sql.
-- Rollback: docs/sql/entities-53.rollback.sql (drops only what this file adds).
-- ===========================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 0B.2  An admin publishing past a blocking check.
--       The reason, the findings it covered and who did it. Append-only.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS studio_check_overrides (
  id            bigserial PRIMARY KEY,
  post_id       bigint REFERENCES posts(id) ON DELETE CASCADE,
  submission_id bigint,
  actor         text NOT NULL,
  reason        text NOT NULL,
  findings      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS studio_check_overrides_post_idx
  ON studio_check_overrides (post_id, created_at DESC);

COMMIT;
