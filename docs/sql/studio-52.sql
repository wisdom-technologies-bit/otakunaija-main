-- ===========================================================================
-- OtakuNaija studio — Prompt 52
-- Additive and idempotent. Safe to run more than once, safe to run on a live
-- database, and the application keeps working before it is run (every read is
-- guarded by lib/studio/features.ts and shows "database update pending" to
-- staff instead of a 500).
--
-- Run order: this whole file, top to bottom, in one psql session. There is no
-- dependency on any other prompt's SQL beyond studio-51.sql, which is already
-- live.
-- ===========================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1.5  Tags and read time on a submission.
--      tags already existed (text[] NOT NULL DEFAULT '{}'); read time did not.
-- ---------------------------------------------------------------------------
ALTER TABLE contributor_submissions
  ADD COLUMN IF NOT EXISTS read_time_override integer;

DO $$
BEGIN
  ALTER TABLE contributor_submissions
    ADD CONSTRAINT contributor_submissions_read_time_override_check
    CHECK (read_time_override IS NULL OR (read_time_override BETWEEN 1 AND 60));
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

COMMIT;
