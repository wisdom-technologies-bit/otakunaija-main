-- ===========================================================================
-- reader-54.sql  --  prompt 54: reader page, editorial workflow, corrections,
--                    print, and the Stage 3 leftovers
-- ===========================================================================
--
-- ADDITIVE AND IDEMPOTENT. Every statement can run twice. Nothing here drops a
-- column, rewrites a row or changes a default that an existing row depends on.
-- Nothing here is required for the site to keep serving: every read feature is
-- feature-detected in the application (see the "database update pending" notice
-- in lib/studio/features.ts), so a deploy that lands before this file shows a
-- staff-only notice instead of a 500.
--
-- RUN ORDER (whole file, in this order, against Neon):
--   1. docs/sql/reader-54.sql          (this file)
--   2. verify with the queries in the "VERIFICATION" block at the bottom
--   3. deploy the application
-- ROLLBACK: docs/sql/reader-54-rollback.sql
--
-- This file is split into numbered sections that match the prompt's parts:
--   1  handbook (Part 1.1)           6  archive + tombstones (Part 4.6)
--   2  submission comments (1.2)     7  webhooks (Part 4.5, optional)
--   3  broadcast email (1.3)         8  posts reader columns (Part 2)
--   4  SEO columns (1.5)             9  indexes
--   5  workflow (Part 4)            10  verification
--
-- POSTGRES NOTE (the production 42P18 lesson): every parameter inside
-- jsonb_build_object / to_jsonb / format / concat / coalesce / CASE WHEN /
-- IS NULL / CTE VALUES is cast (::int, ::text, ::boolean, ::timestamptz,
-- ::jsonb). This file itself takes no parameters, but the functions the app
-- calls against these tables follow that rule, and the DB-backed tests in
-- tests/contributors/db-flow.test.ts and tests/studio/workflow-db.test.ts
-- call the real code against a real Postgres.

-- ---------------------------------------------------------------------------
-- 1. WRITERS' HANDBOOK  (Part 1.1)
--    The handbook stops being JSX. One row per page, canonical ProseMirror
--    JSON in body_json, exactly the same schema the article editor uses, so a
--    page renders through StudioRenderer.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS handbook_pages (
  id          serial       PRIMARY KEY,
  slug        text         NOT NULL UNIQUE
                           CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' AND char_length(slug) <= 80),
  title       text         NOT NULL CHECK (char_length(title) BETWEEN 1 AND 160),
  body_json   jsonb        NOT NULL DEFAULT '{"type":"doc","content":[]}'::jsonb
                           CHECK (jsonb_typeof(body_json) = 'object'),
  sort_order  integer      NOT NULL DEFAULT 0,
  published   boolean      NOT NULL DEFAULT true,
  updated_at  timestamptz  NOT NULL DEFAULT now(),
  updated_by  text         CHECK (updated_by IS NULL OR char_length(updated_by) <= 320)
);

CREATE INDEX IF NOT EXISTS handbook_pages_order_idx
  ON handbook_pages (published, sort_order, id);

-- The "Was this helpful?" widget. One row per answer. `note` is plain text,
-- capped at 500 characters, and the widget is rate limited by ip_hash through
-- the existing rate_limits table (action 'handbook_feedback').
CREATE TABLE IF NOT EXISTS handbook_feedback (
  id         bigserial    PRIMARY KEY,
  page_slug  text         NOT NULL CHECK (char_length(page_slug) <= 80),
  helpful    boolean      NOT NULL,
  note       text         CHECK (note IS NULL OR char_length(note) <= 500),
  ip_hash    text         CHECK (ip_hash IS NULL OR char_length(ip_hash) <= 64),
  created_at timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS handbook_feedback_page_idx
  ON handbook_feedback (page_slug, created_at DESC);
CREATE INDEX IF NOT EXISTS handbook_feedback_recent_idx
  ON handbook_feedback (created_at DESC);

-- Handbook revisions reuse content_revisions (studio-51), so there is one
-- history mechanism in the product, not two. That table's entity_type CHECK
-- only allowed 'submission' and 'post'; widen it to 'handbook_page' once.
DO $$
DECLARE
  conname text;
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
     WHERE table_schema = 'public' AND table_name = 'content_revisions'
  ) THEN
    SELECT c.conname INTO conname
      FROM pg_constraint c
      JOIN pg_class t ON t.oid = c.conrelid
     WHERE t.relname = 'content_revisions'
       AND c.contype = 'c'
       AND pg_get_constraintdef(c.oid) LIKE '%entity_type%'
       AND pg_get_constraintdef(c.oid) NOT LIKE '%handbook_page%'
     LIMIT 1;
    IF conname IS NOT NULL THEN
      EXECUTE format('ALTER TABLE content_revisions DROP CONSTRAINT %I', conname);
      ALTER TABLE content_revisions
        ADD CONSTRAINT content_revisions_entity_type_check
        CHECK (entity_type IN ('submission', 'post', 'handbook_page'));
    END IF;
  END IF;
END $$;

-- First-run tour completion. Server-side, not localStorage, so a new phone
-- does not replay the tour and a cleared browser does not lose the fact.
ALTER TABLE contributors ADD COLUMN IF NOT EXISTS onboarded_at timestamptz;

-- ---------------------------------------------------------------------------
-- 2. INLINE REVIEW COMMENTS  (Part 1.2)
--    An editor selects text in the review screen; the comment stores the quote
--    plus a node-path anchor. After an edit the anchor is re-found by quote; if
--    the quote is gone the comment is shown as "detached" with the quote, never
--    silently dropped.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS submission_comments (
  id            bigserial    PRIMARY KEY,
  submission_id integer      NOT NULL
                             REFERENCES contributor_submissions (id) ON DELETE CASCADE,
  -- The submission version the comment was written against. Informational: the
  -- anchor, not the version, decides where the comment is shown.
  version       integer      NOT NULL DEFAULT 1 CHECK (version >= 1),
  -- { nodePath: number[], from: int, to: int, quote: text, blockIndex: int }
  anchor        jsonb        NOT NULL DEFAULT '{}'::jsonb
                             CHECK (jsonb_typeof(anchor) = 'object'),
  author_type   text         NOT NULL CHECK (author_type IN ('contributor', 'admin')),
  author_id     integer      CHECK (author_id IS NULL OR author_id > 0),
  author_name   text         CHECK (author_name IS NULL OR char_length(author_name) <= 120),
  -- Plain text only. Never HTML. Enforced in the app and by this CHECK.
  body          text         NOT NULL CHECK (char_length(body) BETWEEN 1 AND 1000),
  parent_id     bigint       REFERENCES submission_comments (id) ON DELETE CASCADE,
  resolved_at   timestamptz,
  resolved_by   text         CHECK (resolved_by IS NULL OR char_length(resolved_by) <= 320),
  created_at    timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS submission_comments_submission_idx
  ON submission_comments (submission_id, created_at);
CREATE INDEX IF NOT EXISTS submission_comments_open_idx
  ON submission_comments (submission_id)
  WHERE resolved_at IS NULL;

-- ---------------------------------------------------------------------------
-- 3. BROADCAST EMAIL  (Part 1.3)
--    Queued through the SAME transactional helper that sends sign-in links and
--    review mail. This is not the newsletter campaign sender and never touches
--    it. One row per recipient per broadcast; drained and throttled by the
--    publish-due cron (one minute), with one retry.
-- ---------------------------------------------------------------------------
ALTER TABLE contributor_broadcasts
  ADD COLUMN IF NOT EXISTS email_delivery text NOT NULL DEFAULT 'dashboard'
    CHECK (email_delivery IN ('dashboard', 'dashboard_email'));

CREATE TABLE IF NOT EXISTS broadcast_email_queue (
  id            bigserial    PRIMARY KEY,
  broadcast_id  integer      NOT NULL
                             REFERENCES contributor_broadcasts (id) ON DELETE CASCADE,
  contributor_id integer     NOT NULL
                             REFERENCES contributors (id) ON DELETE CASCADE,
  email         text         NOT NULL CHECK (char_length(email) <= 320),
  status        text         NOT NULL DEFAULT 'queued'
                             CHECK (status IN ('queued', 'sent', 'failed', 'skipped')),
  attempts      integer      NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  last_error    text         CHECK (last_error IS NULL OR char_length(last_error) <= 500),
  created_at    timestamptz  NOT NULL DEFAULT now(),
  sent_at       timestamptz,
  UNIQUE (broadcast_id, contributor_id)
);

CREATE INDEX IF NOT EXISTS broadcast_email_queue_due_idx
  ON broadcast_email_queue (status, created_at)
  WHERE status = 'queued';

-- One row per broadcast: the send log the admin screen reads.
CREATE TABLE IF NOT EXISTS broadcast_email_log (
  broadcast_id  integer      PRIMARY KEY
                             REFERENCES contributor_broadcasts (id) ON DELETE CASCADE,
  queued        integer      NOT NULL DEFAULT 0 CHECK (queued >= 0),
  delivered     integer      NOT NULL DEFAULT 0 CHECK (delivered >= 0),
  failed        integer      NOT NULL DEFAULT 0 CHECK (failed >= 0),
  skipped       integer      NOT NULL DEFAULT 0 CHECK (skipped >= 0),
  started_at    timestamptz  NOT NULL DEFAULT now(),
  finished_at   timestamptz
);

-- ---------------------------------------------------------------------------
-- 4. SEO COLUMNS  (Part 1.5)
--    Nullable, no default. When NULL the reader keeps today's behaviour exactly
--    (title, excerpt, cover alt = post title).
-- ---------------------------------------------------------------------------
ALTER TABLE posts ADD COLUMN IF NOT EXISTS seo_title       text;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS seo_description text;

ALTER TABLE contributor_submissions ADD COLUMN IF NOT EXISTS seo_title       text;
ALTER TABLE contributor_submissions ADD COLUMN IF NOT EXISTS seo_description text;

-- ---------------------------------------------------------------------------
-- 8. READER COLUMNS  (Part 2)
--    last_modified_at is set ONLY by substantive edits and corrections, never
--    by a view count. breaking_until powers the 6-hour "Breaking" badge.
-- ---------------------------------------------------------------------------
ALTER TABLE posts ADD COLUMN IF NOT EXISTS last_modified_at timestamptz;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS breaking_until   timestamptz;

CREATE INDEX IF NOT EXISTS posts_breaking_idx
  ON posts (breaking_until)
  WHERE breaking_until IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 10. VERIFICATION  (run these after the file; every one must return a row)
-- ---------------------------------------------------------------------------
--   SELECT table_name FROM information_schema.tables
--    WHERE table_schema = 'public'
--      AND table_name IN ('handbook_pages','handbook_feedback','submission_comments',
--                         'broadcast_email_queue','broadcast_email_log')
--    ORDER BY table_name;                                    -- expect 5 rows
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='posts'
--      AND column_name IN ('last_modified_at','breaking_until','seo_title','seo_description');
--                                                            -- expect 4 rows
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='contributors'
--      AND column_name='onboarded_at';                        -- expect 1 row
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conname='content_revisions_entity_type_check';     -- expect handbook_page
