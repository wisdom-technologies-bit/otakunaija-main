-- Rollback for docs/sql/studio-52.sql. Drops only what Prompt 52 added.
BEGIN;

ALTER TABLE contributor_submissions
  DROP CONSTRAINT IF EXISTS contributor_submissions_read_time_override_check;
ALTER TABLE contributor_submissions
  DROP COLUMN IF EXISTS read_time_override;

COMMIT;
