-- Rollback for docs/sql/entities-53.sql.
--
-- Drops only what that file created. Nothing else in the database references
-- these tables, so the order below is safe. `series` is left alone.

DROP TABLE IF EXISTS contributor_broadcasts;
DROP TABLE IF EXISTS entity_anilist_cache;
DROP TABLE IF EXISTS entity_edits;
DROP TABLE IF EXISTS entity_mentions;
DROP TABLE IF EXISTS entities;

-- The extension is shared: leave pg_trgm in place if anything else uses it.
-- DROP EXTENSION IF EXISTS pg_trgm;
