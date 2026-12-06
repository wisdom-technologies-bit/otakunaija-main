-- =============================================================================
-- Rollback for docs/sql/contributors.sql
--
-- Drops everything the Phase 1 schema created, in reverse dependency order,
-- including the two `posts` provenance columns.
--
-- WHEN TO RUN: only after the Phase 1 code has been removed from production
-- (or rolled back to a build that does not read these tables). Running this
-- while the Phase 1 build is live will make /contributors and /admin/submissions
-- fail with "relation does not exist".
--
-- WHAT IT DESTROYS: every contributor account, every draft, every submission
-- and every audit row, plus all collected view-quality data. Published posts
-- are NOT deleted: the `posts` rows stay, and only their `contributor_id` /
-- `submission_id` provenance columns are dropped, so a published article
-- survives with `author` still set to the contributor's display name.
--
-- Idempotent: every statement uses IF EXISTS.
--
-- VERIFY AFTERWARDS:
--   SELECT table_name FROM information_schema.tables
--    WHERE table_schema='public' AND table_name LIKE 'contributor%';   -- 0 rows
--   SELECT column_name FROM information_schema.columns
--    WHERE table_name='posts' AND column_name IN ('contributor_id','submission_id'); -- 0 rows
--   SELECT count(*) FROM posts;   -- unchanged
-- =============================================================================

DROP TABLE IF EXISTS post_daily_qualified_views;
DROP TABLE IF EXISTS post_view_events;
DROP TABLE IF EXISTS contributor_submission_events;
DROP TABLE IF EXISTS contributor_submissions;
DROP TABLE IF EXISTS contributor_login_tokens;
DROP TABLE IF EXISTS contributors;

DROP TRIGGER IF EXISTS contributor_submissions_touch_trg ON contributor_submissions;
DROP FUNCTION IF EXISTS contributor_submissions_touch();

DROP INDEX IF EXISTS posts_contributor_idx;
ALTER TABLE posts DROP COLUMN IF EXISTS submission_id;
ALTER TABLE posts DROP COLUMN IF EXISTS contributor_id;
