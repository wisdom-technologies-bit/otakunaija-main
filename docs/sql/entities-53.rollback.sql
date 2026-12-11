-- Rollback for docs/sql/entities-53.sql.
--
-- Drops only what Prompt 53 added, in reverse dependency order. It does NOT
-- touch posts, contributors or anything studio-52 created.
--
--   psql "$DATABASE_URL" -f docs/sql/entities-53.rollback.sql
--
-- Every statement is IF EXISTS, so running it twice is harmless.

BEGIN;

-- Part 6.3 inline review comments
DROP TABLE IF EXISTS submission_comments;

-- Part 6.1 handbook pages
DROP TABLE IF EXISTS handbook_pages;

-- Part 2.4 / 2.3 AniList cache
DROP TABLE IF EXISTS anilist_cache;

-- Part 2 entity graph
DROP TABLE IF EXISTS entity_edits;
DROP TABLE IF EXISTS entity_mentions;
DROP TABLE IF EXISTS entities;

-- Part 0B.2 admin check overrides
DROP TABLE IF EXISTS studio_check_overrides;

COMMIT;
