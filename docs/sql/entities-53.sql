-- Prompt 53, Part 2: the entity database.
--
-- Additive and idempotent. Every read in lib/entities/*.ts is feature-detected,
-- so a deploy that lands before this file shows staff a "database update
-- pending" notice instead of a 500.
--
-- Run order: after docs/sql/studio-52.sql.
-- Rollback: docs/sql/entities-53-rollback.sql

-- Trigram search over names. If the extension cannot be installed (a managed
-- database without superuser), the code falls back to ILIKE, which is slower
-- but correct.
DO $$
BEGIN
  CREATE EXTENSION IF NOT EXISTS pg_trgm;
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'pg_trgm unavailable; entity search falls back to ILIKE';
END
$$;

CREATE TABLE IF NOT EXISTS entities (
  id               bigserial PRIMARY KEY,
  type             text NOT NULL CHECK (type IN ('anime','manga','person','studio','character','company','event','topic')),
  slug             text NOT NULL,
  name             text NOT NULL,
  native_name      text,
  aliases          text[] NOT NULL DEFAULT '{}'::text[],
  summary          text CHECK (summary IS NULL OR char_length(summary) <= 300),
  body_md          text,
  image_public_id  text,
  image_url        text,
  image_alt        text,
  image_credit     text,
  facts            jsonb NOT NULL DEFAULT '{}'::jsonb,
  anilist_id       integer,
  mal_id           integer,
  tmdb_id          integer,
  -- Links to the existing series record instead of duplicating it.
  site_series_id   integer REFERENCES series(id) ON DELETE SET NULL,
  status           text NOT NULL DEFAULT 'active' CHECK (status IN ('active','pending','hidden','merged')),
  merged_into_id   bigint REFERENCES entities(id) ON DELETE SET NULL,
  created_by_type  text NOT NULL DEFAULT 'admin' CHECK (created_by_type IN ('admin','contributor')),
  created_by       text,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entities_aliases_max_10 CHECK (cardinality(aliases) <= 10)
);

CREATE UNIQUE INDEX IF NOT EXISTS entities_type_slug_key ON entities (type, slug);
CREATE UNIQUE INDEX IF NOT EXISTS entities_type_anilist_key ON entities (type, anilist_id) WHERE anilist_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS entities_type_mal_key ON entities (type, mal_id) WHERE mal_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS entities_type_tmdb_key ON entities (type, tmdb_id) WHERE tmdb_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS entities_status_type_idx ON entities (status, type);
CREATE INDEX IF NOT EXISTS entities_merged_into_idx ON entities (merged_into_id) WHERE merged_into_id IS NOT NULL;

-- One index per column rather than one over a concatenation: array_to_string
-- is STABLE, not IMMUTABLE, so Postgres refuses it in an index expression.
-- Aliases get a plain array GIN (exact element lookup) plus the ILIKE scan in
-- lib/entities/queries.ts, which is correct for the volumes this table sees.
DO $$
BEGIN
  CREATE INDEX IF NOT EXISTS entities_name_trgm ON entities USING gin (name gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS entities_native_name_trgm ON entities USING gin (native_name gin_trgm_ops);
  CREATE INDEX IF NOT EXISTS entities_aliases_gin ON entities USING gin (aliases);
EXCEPTION WHEN OTHERS THEN
  RAISE NOTICE 'trigram indexes not created; search falls back to ILIKE';
END
$$;

-- The bidirectional graph: which article mentions which entity, and how often.
CREATE TABLE IF NOT EXISTS entity_mentions (
  id              bigserial PRIMARY KEY,
  entity_id       bigint NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  source_type     text NOT NULL CHECK (source_type IN ('post','submission')),
  source_id       bigint NOT NULL,
  count           integer NOT NULL DEFAULT 1,
  first_position  integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT entity_mentions_unique UNIQUE (entity_id, source_type, source_id)
);

CREATE INDEX IF NOT EXISTS entity_mentions_source_idx ON entity_mentions (source_type, source_id);
CREATE INDEX IF NOT EXISTS entity_mentions_entity_idx ON entity_mentions (entity_id, first_position);

-- Append-only audit for every change to an entity.
CREATE TABLE IF NOT EXISTS entity_edits (
  id          bigserial PRIMARY KEY,
  entity_id   bigint NOT NULL REFERENCES entities(id) ON DELETE CASCADE,
  actor       text NOT NULL,
  action      text NOT NULL,
  diff        jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS entity_edits_entity_idx ON entity_edits (entity_id, created_at DESC);

-- AniList responses, kept for 24 h so one search does not hammer the API.
CREATE TABLE IF NOT EXISTS entity_anilist_cache (
  cache_key   text PRIMARY KEY,
  payload     jsonb NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS entity_anilist_cache_created_idx ON entity_anilist_cache (created_at);

-- ---------------------------------------------------------------------------
-- Writer broadcasts (Part 6.2)
--
-- A note from an editor to every writer, shown at the top of the contributor
-- dashboard. Deliberately separate from site_announcements: those are for
-- readers on the public site, these are internal and never rendered publicly.
-- Additive and idempotent.
-- ---------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS contributor_broadcasts (
  id bigserial PRIMARY KEY,
  title text NOT NULL CHECK (char_length(title) BETWEEN 1 AND 120),
  body_md text NOT NULL DEFAULT '' CHECK (char_length(body_md) <= 4000),
  level text NOT NULL DEFAULT 'info' CHECK (level IN ('info', 'notice', 'urgent')),
  created_by text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  archived_at timestamptz
);

CREATE INDEX IF NOT EXISTS contributor_broadcasts_live_idx
  ON contributor_broadcasts (created_at DESC)
  WHERE archived_at IS NULL;
