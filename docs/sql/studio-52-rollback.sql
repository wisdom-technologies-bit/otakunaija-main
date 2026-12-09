-- Rollback for docs/sql/studio-52.sql. Drops only what Prompt 52 added.
BEGIN;

ALTER TABLE contributor_submissions
  DROP CONSTRAINT IF EXISTS contributor_submissions_read_time_override_check;
ALTER TABLE contributor_submissions
  DROP COLUMN IF EXISTS read_time_override;

-- 3.1 media library. The images themselves live in Cloudinary; dropping this
-- table loses only the record of them, never a file an article points at.
DROP INDEX IF EXISTS studio_media_assets_contributor_idx;
DROP INDEX IF EXISTS studio_media_assets_recent_idx;
DROP TABLE IF EXISTS studio_media_assets;

-- 3.2 broken-link results.
DROP INDEX IF EXISTS studio_link_checks_broken_idx;
DROP TABLE IF EXISTS studio_link_checks;

-- 3.4 slug redirects. Dropping this makes old renamed URLs 404 again; the
-- articles themselves are untouched.
DROP INDEX IF EXISTS studio_slug_redirects_target_idx;
DROP TABLE IF EXISTS studio_slug_redirects;

COMMIT;
