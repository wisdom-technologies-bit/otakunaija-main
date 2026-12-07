-- =============================================================================
-- OtakuNaija Writing Studio - Prompt 51 rollback
--
-- Run this ONLY to undo docs/sql/studio-51.sql. It drops the objects that file
-- created and nothing else. `posts.content` and `contributor_submissions.content_md`
-- are untouched: the derived markdown is still there, so every reader, RSS feed,
-- newsletter and the news automation keep working with the studio gone.
--
-- ORDER: run this BEFORE deploying a build that no longer knows about the studio.
-- Running it while the studio build is live is safe but degraded: the code
-- detects the missing objects and shows "database update pending".
--
-- VERIFICATION (expect 0 rows, then 0 rows):
--   SELECT table_name FROM information_schema.tables
--    WHERE table_schema='public'
--      AND table_name IN ('content_revisions','contributor_notifications');
--   SELECT table_name FROM information_schema.columns
--    WHERE column_name='content_json';
-- =============================================================================

DROP TABLE IF EXISTS contributor_notifications;
DROP TABLE IF EXISTS content_revisions;

ALTER TABLE contributor_submissions DROP COLUMN IF EXISTS content_json;
ALTER TABLE posts                   DROP COLUMN IF EXISTS content_json;
