-- =============================================================================
-- OtakuNaija Contributor Program - Phase 1 schema
--
-- RUN ORDER (run this file BEFORE deploying the Phase 1 code):
--   1. docs/sql/contributors.sql        <- this file
--   2. deploy the `contributors-50` build
--
-- Everything here is additive and idempotent: running it twice is harmless.
-- Nothing in this file changes an existing row, drops a column, or alters an
-- existing query's result set. The two new `posts` columns are NULLABLE with no
-- default, so every `SELECT * FROM posts` in lib/posts.ts keeps returning
-- exactly the same posts it returns today.
--
-- WHY DRAFTS ARE NOT IN `posts`
--   `posts` is read with `SELECT *` by the featured, trending, listing, search,
--   related, sitemap, RSS and newsletter queries. A `status` column there would
--   leak unpublished drafts through every one of them unless every query was
--   rewritten at once. Drafts and submissions therefore live in
--   `contributor_submissions`, and a row is written to `posts` only at
--   approval/publish time. `posts.contributor_id` / `posts.submission_id` are
--   provenance only, never a visibility switch.
--
-- VERIFICATION QUERIES (run after this file, expect the counts shown):
--   -- 1. six new tables, all empty
--   SELECT table_name FROM information_schema.tables
--    WHERE table_schema = 'public'
--      AND table_name IN ('contributors','contributor_login_tokens',
--        'contributor_submissions','contributor_submission_events',
--        'post_view_events','post_daily_qualified_views')
--    ORDER BY table_name;                                   -- expect 6 rows
--
--   -- 2. the two nullable posts columns exist and every existing row is NULL
--   SELECT count(*) AS posts,
--          count(contributor_id) AS with_contributor,
--          count(submission_id)  AS with_submission
--     FROM posts;                     -- expect with_contributor = 0, with_submission = 0
--
--   -- 3. no draft can ever appear in a public query: the drafts table is not
--   --    joined by any public read. Spot-check the public list still works:
--   SELECT count(*) FROM posts;                              -- unchanged from before
--
--   -- 4. the qualified-view unique key exists (idempotency of the beacon)
--   SELECT indexname FROM pg_indexes
--    WHERE tablename = 'post_view_events'
--      AND indexname = 'post_view_events_post_day_visitor_key';   -- expect 1 row
--
-- RETENTION: raw rows in `post_view_events` older than 90 days may be deleted
-- after they have been aggregated into `post_daily_qualified_views`. The cron
-- route /api/cron/contributor-views does the aggregation and the prune.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. contributors
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contributors (
  id                 serial       PRIMARY KEY,
  -- Always stored lower-cased; the CHECK makes that a database guarantee.
  email              text         NOT NULL UNIQUE CHECK (email = lower(email)),
  display_name       text         NOT NULL
                                  CHECK (char_length(display_name) BETWEEN 1 AND 80),
  -- URL-safe, reserved words blocked in app code (lib/contributors/constants.ts).
  slug               text         NOT NULL UNIQUE
                                  CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'
                                         AND char_length(slug) BETWEEN 2 AND 60),
  bio                text         CHECK (bio IS NULL OR char_length(bio) <= 500),
  avatar_url         text         CHECK (avatar_url IS NULL OR char_length(avatar_url) <= 1000),
  -- [{ "url": "https://...", "label": "..." }], at most 4, https only (app-enforced).
  links              jsonb        NOT NULL DEFAULT '[]'::jsonb
                                  CHECK (jsonb_typeof(links) = 'array'
                                         AND jsonb_array_length(links) <= 4),
  country            text         CHECK (country IS NULL OR char_length(country) <= 60),
  status             text         NOT NULL DEFAULT 'active'
                                  CHECK (status IN ('active', 'suspended', 'banned')),
  -- 0 new, 1 proven, 2 trusted. Phase 1 uses it only for submission limits.
  trust_level        smallint     NOT NULL DEFAULT 0 CHECK (trust_level BETWEEN 0 AND 2),
  -- Bumped to revoke every outstanding session for this contributor.
  session_version    integer      NOT NULL DEFAULT 1 CHECK (session_version >= 1),
  terms_version      text,
  terms_accepted_at  timestamptz,
  -- Stored only. NOT verified and NOT used to pay anyone in Phase 1.
  airtm_email        text         CHECK (airtm_email IS NULL OR char_length(airtm_email) <= 320),
  created_at         timestamptz  NOT NULL DEFAULT now(),
  last_login_at      timestamptz,
  -- Admin-only free text. Never rendered publicly.
  notes              text         CHECK (notes IS NULL OR char_length(notes) <= 5000)
);

CREATE INDEX IF NOT EXISTS contributors_status_idx     ON contributors (status);
CREATE INDEX IF NOT EXISTS contributors_created_at_idx ON contributors (created_at DESC);

-- ---------------------------------------------------------------------------
-- 2. contributor_login_tokens  (passwordless magic links)
--    Only the sha256 of the token is stored. The token itself never touches
--    the database, a log line, or an error message.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contributor_login_tokens (
  id             serial       PRIMARY KEY,
  token_hash     text         NOT NULL UNIQUE
                              CHECK (token_hash ~ '^[0-9a-f]{64}$'),
  contributor_id integer      NOT NULL REFERENCES contributors (id) ON DELETE CASCADE,
  email          text         NOT NULL CHECK (email = lower(email)),
  expires_at     timestamptz  NOT NULL,
  used_at        timestamptz,
  -- sha256(VIEW-independent salt + ip). Used to recognise a contributor's own
  -- views in the qualified-view pipeline; never the raw IP.
  ip_hash        text,
  created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contributor_login_tokens_contributor_idx
  ON contributor_login_tokens (contributor_id, created_at DESC);
CREATE INDEX IF NOT EXISTS contributor_login_tokens_expiry_idx
  ON contributor_login_tokens (expires_at);

-- ---------------------------------------------------------------------------
-- 3. contributor_submissions  (one row per draft/submission)
--    post_id IS NULL  -> a new article that has never been published
--    post_id NOT NULL -> an EDIT proposal for that live post
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contributor_submissions (
  id             serial       PRIMARY KEY,
  contributor_id integer      NOT NULL REFERENCES contributors (id) ON DELETE CASCADE,
  post_id        integer,
  title          text         NOT NULL DEFAULT '' CHECK (char_length(title) <= 200),
  slug           text         CHECK (slug IS NULL OR char_length(slug) <= 200),
  excerpt        text         CHECK (excerpt IS NULL OR char_length(excerpt) <= 400),
  content_md     text         NOT NULL DEFAULT '' CHECK (char_length(content_md) <= 200000),
  cover_image    text         CHECK (cover_image IS NULL OR char_length(cover_image) <= 1000),
  cover_credit   text         CHECK (cover_credit IS NULL OR char_length(cover_credit) <= 300),
  -- Reuses BLOG_CATEGORIES (lib/posts.ts). Kept as text so a category can be
  -- renamed without a migration; the app validates the value.
  category       text         CHECK (category IS NULL OR char_length(category) <= 40),
  tags           text[]       NOT NULL DEFAULT '{}'::text[]
                              CHECK (cardinality(tags) <= 5),
  -- [{ "url": "https://...", "label": "..." }]
  sources        jsonb        NOT NULL DEFAULT '[]'::jsonb
                              CHECK (jsonb_typeof(sources) = 'array'
                                     AND jsonb_array_length(sources) <= 10),
  -- 'unpublished' is set by an admin who removed a live post; the row keeps the
  -- content so it can be published again.
  status         text         NOT NULL DEFAULT 'draft'
                              CHECK (status IN ('draft', 'submitted', 'changes_requested',
                                                'approved', 'rejected', 'withdrawn', 'unpublished')),
  editor_note    text         CHECK (editor_note IS NULL OR char_length(editor_note) <= 5000),
  version        integer      NOT NULL DEFAULT 1 CHECK (version >= 1),
  word_count     integer      NOT NULL DEFAULT 0 CHECK (word_count >= 0),
  -- Originality/duplicate report written at submit time. Never auto-rejects.
  similarity     jsonb,
  created_at     timestamptz  NOT NULL DEFAULT now(),
  updated_at     timestamptz  NOT NULL DEFAULT now(),
  submitted_at   timestamptz,
  reviewed_at    timestamptz,
  reviewed_by    text,
  CONSTRAINT contributor_submissions_post_fk
    FOREIGN KEY (post_id) REFERENCES posts (id) ON DELETE SET NULL
);

CREATE INDEX IF NOT EXISTS contributor_submissions_contributor_status_idx
  ON contributor_submissions (contributor_id, status);
CREATE INDEX IF NOT EXISTS contributor_submissions_status_submitted_idx
  ON contributor_submissions (status, submitted_at);
CREATE INDEX IF NOT EXISTS contributor_submissions_post_idx
  ON contributor_submissions (post_id) WHERE post_id IS NOT NULL;

-- Keep updated_at honest even for manual edits in the SQL editor.
CREATE OR REPLACE FUNCTION contributor_submissions_touch() RETURNS trigger AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS contributor_submissions_touch_trg ON contributor_submissions;
CREATE TRIGGER contributor_submissions_touch_trg
  BEFORE UPDATE ON contributor_submissions
  FOR EACH ROW EXECUTE FUNCTION contributor_submissions_touch();

-- ---------------------------------------------------------------------------
-- 4. contributor_submission_events  (append-only audit; one row per change)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contributor_submission_events (
  id            serial       PRIMARY KEY,
  submission_id integer      NOT NULL
                             REFERENCES contributor_submissions (id) ON DELETE CASCADE,
  actor_type    text         NOT NULL CHECK (actor_type IN ('contributor', 'admin', 'system')),
  actor         text,
  action        text         NOT NULL CHECK (char_length(action) BETWEEN 1 AND 60),
  detail        jsonb        NOT NULL DEFAULT '{}'::jsonb,
  created_at    timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contributor_submission_events_submission_idx
  ON contributor_submission_events (submission_id, created_at);

-- ---------------------------------------------------------------------------
-- 5. posts provenance columns (NULLABLE, no default, nothing else changes)
-- ---------------------------------------------------------------------------
ALTER TABLE posts ADD COLUMN IF NOT EXISTS contributor_id integer;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS submission_id  integer;

CREATE INDEX IF NOT EXISTS posts_contributor_idx
  ON posts (contributor_id) WHERE contributor_id IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Qualified view pipeline (collect now, use in Phase 2)
--    No raw IP and no raw user-agent is ever stored: `visitor_hash` is
--    sha256(VIEW_HASH_SECRET + UTC day + ip + UA family) and rotates daily.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS post_view_events (
  id           bigserial    PRIMARY KEY,
  post_id      integer      NOT NULL,
  day          date         NOT NULL,
  visitor_hash text         NOT NULL CHECK (char_length(visitor_hash) = 64),
  qualified    boolean      NOT NULL DEFAULT false,
  dwell_ms     integer      CHECK (dwell_ms IS NULL OR dwell_ms >= 0),
  -- 'bot' | 'own' | 'no_interaction' | 'short_dwell' | 'rate_limited' | 'duplicate'
  reason       text         CHECK (reason IS NULL OR char_length(reason) <= 40),
  created_at   timestamptz  NOT NULL DEFAULT now(),
  -- One row per visitor per post per UTC day: the beacon is idempotent.
  CONSTRAINT post_view_events_post_day_visitor_key
    UNIQUE (post_id, day, visitor_hash)
);

CREATE INDEX IF NOT EXISTS post_view_events_post_day_idx
  ON post_view_events (post_id, day);
CREATE INDEX IF NOT EXISTS post_view_events_day_idx
  ON post_view_events (day);

CREATE TABLE IF NOT EXISTS post_daily_qualified_views (
  post_id           integer NOT NULL,
  day               date    NOT NULL,
  qualified_uniques integer NOT NULL DEFAULT 0 CHECK (qualified_uniques >= 0),
  raw_events        integer NOT NULL DEFAULT 0 CHECK (raw_events >= 0),
  PRIMARY KEY (post_id, day)
);
