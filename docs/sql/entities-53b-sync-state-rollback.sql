-- Rollback for docs/sql/entities-53b-sync-state.sql.
--
-- Dropping this table loses only the sweep cursor: the next run starts at page
-- 1 and re-walks the popularity order, which is what the sync did before the
-- table existed. No entity, mention or edit row is touched.

DROP TABLE IF EXISTS entity_sync_state;
