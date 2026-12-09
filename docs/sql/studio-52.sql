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

-- ---------------------------------------------------------------------------
-- 3.1  The media library: one row per accepted upload.
--      Before this an upload left nothing behind but a URL inside one article,
--      so nobody could answer who uploaded it, whether it is credited, or
--      whether it is used anywhere else.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS studio_media_assets (
  id             bigserial PRIMARY KEY,
  public_id      text NOT NULL UNIQUE,
  url            text NOT NULL,
  kind           text NOT NULL CHECK (kind IN ('avatar', 'cover', 'inline')),
  format         text,
  width          integer,
  height         integer,
  bytes          integer,
  alt            text,
  credit         text,
  contributor_id bigint REFERENCES contributors(id) ON DELETE SET NULL,
  admin_email    text,
  created_at     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS studio_media_assets_recent_idx
  ON studio_media_assets (created_at DESC);

CREATE INDEX IF NOT EXISTS studio_media_assets_contributor_idx
  ON studio_media_assets (contributor_id);

-- ---------------------------------------------------------------------------
-- 3.2  Broken-link sweep results, written by the nightly cron.
--      One row per article and URL, replaced on every check.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS studio_link_checks (
  id         bigserial PRIMARY KEY,
  post_id    bigint NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  url        text NOT NULL,
  status     integer NOT NULL,
  ok         boolean NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (post_id, url)
);

CREATE INDEX IF NOT EXISTS studio_link_checks_broken_idx
  ON studio_link_checks (ok, checked_at DESC);

-- ---------------------------------------------------------------------------
-- 3.4  Slugs that moved, so a rename does not break every existing link.
--      Chains are repaired on write (a -> b then b -> c leaves a -> c), and the
--      reader follows at most three hops.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS studio_slug_redirects (
  id         bigserial PRIMARY KEY,
  from_slug  text NOT NULL UNIQUE,
  to_slug    text NOT NULL,
  post_id    bigint REFERENCES posts(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (from_slug <> to_slug)
);

CREATE INDEX IF NOT EXISTS studio_slug_redirects_target_idx
  ON studio_slug_redirects (to_slug);
