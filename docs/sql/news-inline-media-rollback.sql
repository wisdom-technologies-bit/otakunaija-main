-- Rollback for docs/sql/news-inline-media.sql.
--
-- Dropping this removes the pictures and players from published news articles.
-- The articles themselves, and the image files in Cloudinary, are untouched:
-- only the record of which picture sat after which paragraph is lost.
BEGIN;

ALTER TABLE posts DROP COLUMN IF EXISTS inline_media;

COMMIT;
