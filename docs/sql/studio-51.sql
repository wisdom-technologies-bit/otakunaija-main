-- =============================================================================
-- OtakuNaija Writing Studio - Prompt 51 schema
--
-- RUN ORDER (run this file BEFORE deploying the studio build):
--   1. docs/sql/studio-51.sql        <- this file
--   2. deploy the `studio-51` build
--   (contributors.sql, newsletter.sql, news-automation.sql, announcements.sql,
--    upcoming-anime.sql and series-upcoming-logos.sql must already be applied)
--
-- Everything here is additive and idempotent: running it twice is harmless.
-- Nothing in this file changes an existing row, drops a column, or alters an
-- existing query's result set. Both new `posts`/`contributor_submissions`
-- columns are NULLABLE with no default, so every `SELECT *` keeps returning
-- exactly the rows it returns today. `posts.content` stays the derived markdown
-- that RSS, the newsletter, search and the news automation read.
--
-- THE CODE DOES NOT REQUIRE THIS FILE TO BOOT. Every studio read/write that
-- touches a new table or column is guarded (see lib/studio/features.ts) and
-- degrades to "database update pending" instead of throwing, because Render can
-- deploy before this file is run. Run it as soon as the deploy is green.
--
-- VERIFICATION QUERIES (run after this file, expect the counts shown):
--   -- 1. both columns exist and are nullable jsonb
--   SELECT table_name, column_name, data_type, is_nullable
--     FROM information_schema.columns
--    WHERE column_name = 'content_json'
--    ORDER BY table_name;                                  -- 2 rows, is_nullable = YES
--   -- 2. two new tables, both empty
--   SELECT table_name FROM information_schema.tables
--    WHERE table_schema = 'public'
--      AND table_name IN ('content_revisions', 'contributor_notifications');
--                                                          -- 2 rows
--   -- 3. indexes
--   SELECT indexname FROM pg_indexes
--    WHERE tablename IN ('content_revisions', 'contributor_notifications')
--    ORDER BY indexname;                                   -- 6 rows
--   -- 4. nothing was rewritten
--   SELECT count(*) FROM posts WHERE content_json IS NOT NULL;   -- 0
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. Structured content. Canonical for studio writes; NULL means "this row was
--    written before the studio and its markdown `content` is the truth".
-- ---------------------------------------------------------------------------
ALTER TABLE posts                    ADD COLUMN IF NOT EXISTS content_json jsonb;
ALTER TABLE contributor_submissions  ADD COLUMN IF NOT EXISTS content_json jsonb;

COMMENT ON COLUMN posts.content_json IS
  'ProseMirror doc for studio-authored posts. posts.content remains the derived markdown.';
COMMENT ON COLUMN contributor_submissions.content_json IS
  'ProseMirror doc for studio-authored drafts. content_md remains the derived markdown.';

-- ---------------------------------------------------------------------------
-- 2. content_revisions: append-only history. A restore inserts a new row, it
--    never rewrites an old one.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS content_revisions (
  id             bigserial    PRIMARY KEY,
  entity_type    text         NOT NULL CHECK (entity_type IN ('submission', 'post')),
  entity_id      integer      NOT NULL,
  contributor_id integer      REFERENCES contributors (id) ON DELETE SET NULL,
  editor_email   text         CHECK (editor_email IS NULL OR char_length(editor_email) <= 320),
  version        integer      NOT NULL CHECK (version >= 1),
  title          text,
  excerpt        text,
  content_json   jsonb,
  content_md     text,
  word_count     integer      CHECK (word_count IS NULL OR word_count >= 0),
  reason         text         NOT NULL CHECK (reason IN (
                   'autosave_checkpoint', 'manual_save', 'submit', 'changes_requested',
                   'approve', 'admin_edit', 'restore')),
  created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS content_revisions_entity_idx
  ON content_revisions (entity_type, entity_id, created_at DESC);

CREATE INDEX IF NOT EXISTS content_revisions_contributor_idx
  ON content_revisions (contributor_id, created_at DESC)
  WHERE contributor_id IS NOT NULL;

-- Autosave checkpoints are prunable; explicit saves never are (see
-- pruneAutosaveRevisions in lib/studio/revisions.ts).
CREATE INDEX IF NOT EXISTS content_revisions_prune_idx
  ON content_revisions (created_at)
  WHERE reason = 'autosave_checkpoint';

-- ---------------------------------------------------------------------------
-- 3. contributor_notifications: the in-app inbox. Emails are unchanged and keep
--    being sent by the Phase 1 code.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS contributor_notifications (
  id             bigserial    PRIMARY KEY,
  contributor_id integer      NOT NULL REFERENCES contributors (id) ON DELETE CASCADE,
  kind           text         NOT NULL CHECK (kind IN (
                   'submitted', 'approved', 'changes_requested', 'rejected',
                   'published', 'suspended', 'terms_changed', 'system')),
  title          text         NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body           text         CHECK (body IS NULL OR char_length(body) <= 2000),
  href           text         CHECK (href IS NULL OR char_length(href) <= 500),
  read_at        timestamptz,
  created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS contributor_notifications_inbox_idx
  ON contributor_notifications (contributor_id, read_at, created_at DESC);

-- ---------------------------------------------------------------------------
-- 4. Rollback
--    docs/sql/studio-51.rollback.sql drops exactly what this file adds and
--    leaves every pre-existing row untouched. Rolling back while the studio
--    build is live is safe: the code detects the missing objects and shows
--    "database update pending" instead of throwing.
-- ---------------------------------------------------------------------------
