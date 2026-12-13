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
--   1  handbook (Part 1.1)           7  webhooks (Part 4.5, optional -- see note)
--   2  submission comments (1.2)     8  posts reader columns (Part 2)
--   3  broadcast email (1.3)         9  indexes
--   4  SEO columns (1.5)            10  verification
--   5  workflow (Part 4)            11  corrections (Part 3)
--   6  archive + tombstones (4.6)   12  error reports (Part 3)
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

-- The cover's own alt text and credit (Part 2: "use the cover's real alt and
-- credit"). Before this the editor collected the alt text, the checks required
-- it, and the reader then used the article TITLE as the alt and showed no
-- credit at all. Both are nullable: an old post falls back to today's
-- behaviour, and nothing has to be backfilled.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS cover_alt    text;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS cover_credit text;

-- The submission keeps the alt text the writer typed, so publishing can copy it
-- across instead of guessing from the title.
ALTER TABLE contributor_submissions ADD COLUMN IF NOT EXISTS cover_alt text;

CREATE INDEX IF NOT EXISTS posts_breaking_idx
  ON posts (breaking_until)
  WHERE breaking_until IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 5. EDITORIAL WORKFLOW  (Part 4)
--    One status machine for a submission, one audit row per move. The states
--    below are the seven the product already used plus the two this prompt
--    adds: 'scheduled' (approved, waiting for its publication time) and
--    'archived' (was live, taken down).
--
--    draft -> submitted -> approved -> scheduled -> published
--                    \-> changes_requested -> submitted
--    any of draft/submitted/approved/scheduled -> withdrawn
--    submitted/approved -> rejected
--    published -> archived
--
--    posts.published_at in the FUTURE is what makes a scheduled post invisible:
--    every public query filters on it (see lib/posts.ts). There is no separate
--    "is it public" flag that can drift out of step with the timestamp.
-- ---------------------------------------------------------------------------
ALTER TABLE contributor_submissions
  ADD COLUMN IF NOT EXISTS scheduled_for timestamptz,
  -- The editor's own zone, stored so the item shows the time they meant even
  -- if the site's default changes. Africa/Lagos is the default everywhere.
  ADD COLUMN IF NOT EXISTS scheduled_tz text,
  -- Embargo: an approved piece may not go live before this instant, and the
  -- note is required when the flag is set.
  ADD COLUMN IF NOT EXISTS embargo_until timestamptz,
  ADD COLUMN IF NOT EXISTS embargo_note text,
  -- The publisher's retry accounting. Three attempts, then publish_failed.
  ADD COLUMN IF NOT EXISTS publish_attempts integer NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS publish_last_error text;

CREATE INDEX IF NOT EXISTS contributor_submissions_scheduled_idx
  ON contributor_submissions (scheduled_for)
  WHERE scheduled_for IS NOT NULL;

-- Widen the status CHECK to the two new states. Idempotent: the block finds the
-- existing constraint by its definition and rewrites it only when it is narrow.
DO $$
DECLARE
  conname text;
BEGIN
  SELECT c.conname INTO conname
    FROM pg_constraint c
    JOIN pg_class t ON t.oid = c.conrelid
   WHERE t.relname = 'contributor_submissions'
     AND c.contype = 'c'
     AND pg_get_constraintdef(c.oid) LIKE '%status%'
     AND pg_get_constraintdef(c.oid) LIKE '%submitted%'
     AND NOT (
           pg_get_constraintdef(c.oid) LIKE '%scheduled%'
       AND pg_get_constraintdef(c.oid) LIKE '%archived%'
       AND pg_get_constraintdef(c.oid) LIKE '%unpublished%'
     )
   LIMIT 1;
  IF conname IS NOT NULL THEN
    EXECUTE format('ALTER TABLE contributor_submissions DROP CONSTRAINT %I', conname);
    ALTER TABLE contributor_submissions
      ADD CONSTRAINT contributor_submissions_status_check
      CHECK (status IN ('draft', 'submitted', 'changes_requested', 'approved',
                        'scheduled', 'published', 'unpublished', 'rejected',
                        'withdrawn', 'archived'));
  END IF;
END $$;

-- Who moved it, from where to where, and why. Append-only: nothing in the app
-- updates or deletes a row here, so the history cannot be rewritten by an edit.
CREATE TABLE IF NOT EXISTS workflow_transitions (
  id            bigserial    PRIMARY KEY,
  submission_id integer      NOT NULL
                             REFERENCES contributor_submissions (id) ON DELETE CASCADE,
  from_status   text         CHECK (from_status IS NULL OR char_length(from_status) <= 32),
  to_status     text         NOT NULL CHECK (char_length(to_status) <= 32),
  actor_type    text         NOT NULL CHECK (actor_type IN ('contributor', 'admin', 'system')),
  actor_name    text         CHECK (actor_name IS NULL OR char_length(actor_name) <= 320),
  note          text         CHECK (note IS NULL OR char_length(note) <= 1000),
  created_at    timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS workflow_transitions_submission_idx
  ON workflow_transitions (submission_id, created_at DESC);

-- ---------------------------------------------------------------------------
-- 6. ARCHIVE + TOMBSTONES  (Part 4.6)
--    Archiving is a soft delete with a public consequence: the URL stops
--    serving the article and the slug is remembered, so a later post cannot
--    quietly inherit an address readers already shared.
-- ---------------------------------------------------------------------------
ALTER TABLE posts ADD COLUMN IF NOT EXISTS archived_at timestamptz;
ALTER TABLE posts ADD COLUMN IF NOT EXISTS archive_reason text
  CHECK (archive_reason IS NULL OR char_length(archive_reason) <= 300);

CREATE INDEX IF NOT EXISTS posts_live_idx
  ON posts (published_at DESC)
  WHERE archived_at IS NULL;

-- The archive store (Part 4.6). Archiving REMOVES the row from `posts` (a
-- published-only table), so the full document is copied here first: nothing an
-- editor wrote is ever lost, and "unarchive" restores the words rather than
-- pretending they were never taken down.
CREATE TABLE IF NOT EXISTS post_archive (
  id              bigserial    PRIMARY KEY,
  post_id         integer      NOT NULL,
  slug            text         NOT NULL,
  title           text         NOT NULL,
  excerpt         text         NOT NULL DEFAULT '',
  content         text         NOT NULL DEFAULT '',
  content_json    jsonb,
  cover_image     text,
  cover_alt       text,
  cover_credit    text,
  category        text         NOT NULL DEFAULT 'News',
  author          text         NOT NULL DEFAULT 'OtakuNaija Team',
  tags            text[],
  read_time       integer,
  contributor_id  integer,
  submission_id   integer,
  published_at    timestamptz,
  created_at      timestamptz,
  archived_at     timestamptz  NOT NULL DEFAULT now(),
  archived_by     text,
  reason          text         CHECK (reason IS NULL OR char_length(reason) <= 300),
  replaced_by     text         CHECK (replaced_by IS NULL OR char_length(replaced_by) <= 200),
  restored_at     timestamptz
);

CREATE INDEX IF NOT EXISTS post_archive_slug_idx ON post_archive (slug, archived_at DESC);

CREATE TABLE IF NOT EXISTS post_slug_tombstones (
  slug        text         PRIMARY KEY CHECK (char_length(slug) BETWEEN 1 AND 200),
  post_id     integer      CHECK (post_id IS NULL OR post_id > 0),
  archived_at timestamptz  NOT NULL DEFAULT now(),
  reason      text         CHECK (reason IS NULL OR char_length(reason) <= 300)
);

-- Optional replacement address for a tombstone: when it is set the old URL
-- answers 301 instead of 410. Declared after the CREATE so this file still runs
-- in order on an empty database.
ALTER TABLE post_slug_tombstones ADD COLUMN IF NOT EXISTS replaced_by text
  CHECK (replaced_by IS NULL OR char_length(replaced_by) <= 200);

-- ---------------------------------------------------------------------------
-- 11. CORRECTIONS AND UPDATES  (Part 3.1)
--    An append-only, dated log on the article. Four kinds, because a
--    clarification is not a correction and a retraction note is not an update:
--      update          the story moved on
--      correction      something we published was wrong
--      clarification   the wording was ambiguous, nothing was wrong
--      retraction_note the piece was withdrawn, and why
--    `body_json` is the same strict inline-rich subset the studio uses
--    (paragraphs, links, marks) so a correction can carry a link to the fix.
--    `summary` is what the badge and the RSS item show (<=140 chars).
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS post_updates (
  id              bigserial    PRIMARY KEY,
  post_id         integer      NOT NULL REFERENCES posts (id) ON DELETE CASCADE,
  kind            text         NOT NULL
                               CHECK (kind IN ('update', 'correction',
                                               'clarification', 'retraction_note')),
  summary         text         CHECK (summary IS NULL OR char_length(summary) BETWEEN 1 AND 140),
  body_json       jsonb        NOT NULL DEFAULT '{"type":"doc","content":[]}'::jsonb
                               CHECK (jsonb_typeof(body_json) = 'object'),
  body_text       text         NOT NULL DEFAULT '' CHECK (char_length(body_text) <= 4000),
  pinned          boolean      NOT NULL DEFAULT false,
  -- False for a clarification: it did not change the facts, so the article's
  -- "Updated" date must not move for it.
  bumps_modified  boolean      NOT NULL DEFAULT true,
  created_by_type text         NOT NULL DEFAULT 'admin'
                               CHECK (created_by_type IN ('admin', 'contributor', 'system')),
  created_by      text         CHECK (created_by IS NULL OR char_length(created_by) <= 320),
  created_at      timestamptz  NOT NULL DEFAULT now(),
  -- Append-only: an entry can be corrected for ten minutes, then it is history.
  edited_at       timestamptz,
  hidden_at       timestamptz
);

CREATE INDEX IF NOT EXISTS post_updates_post_idx
  ON post_updates (post_id, pinned DESC, created_at DESC);

-- ---------------------------------------------------------------------------
-- 12. ERROR REPORTS  (Part 3.3)
--    The reader's "Report an error" form. One row per report, rate limited by
--    ip_hash through the existing rate_limits table (action 'error_report').
--    Nothing here is shown publicly: this is an inbox for staff, and nothing
--    it contains ever publishes on its own.
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS error_reports (
  id          bigserial    PRIMARY KEY,
  post_id     integer      CHECK (post_id IS NULL OR post_id > 0),
  post_slug   text         NOT NULL CHECK (char_length(post_slug) <= 200),
  -- The passage the reader had selected, when there was one.
  quote       text         CHECK (quote IS NULL OR char_length(quote) <= 500),
  message     text         NOT NULL CHECK (char_length(message) BETWEEN 1 AND 1000),
  contact     text         CHECK (contact IS NULL OR char_length(contact) <= 320),
  page_url    text         CHECK (page_url IS NULL OR char_length(page_url) <= 1000),
  status      text         NOT NULL DEFAULT 'new'
                           CHECK (status IN ('new', 'accepted', 'rejected', 'duplicate')),
  handled_by  text         CHECK (handled_by IS NULL OR char_length(handled_by) <= 320),
  handled_at  timestamptz,
  ip_hash     text         CHECK (ip_hash IS NULL OR char_length(ip_hash) <= 64),
  created_at  timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS error_reports_status_idx
  ON error_reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS error_reports_post_idx
  ON error_reports (post_slug, created_at DESC);

-- 7. WEBHOOKS  (Part 4.5, optional)
--    DELIBERATELY NOT CREATED. The brief for this section arrived truncated at
--    "design around t", so the payload, the signing scheme and the retry policy
--    are unknown. Inventing an outbound webhook contract that a partner would
--    then build against is worse than not having one, so nothing is added here
--    and no code sends anything. Re-send the section and it is a small table
--    plus a drain in the publish-due cron.
-- ---------------------------------------------------------------------------

-- ---------------------------------------------------------------------------
-- 9. INDEXES  (the ones the queries above actually use)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS posts_contributor_idx
  ON posts (contributor_id)
  WHERE contributor_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS posts_live_breaking_idx
  ON posts (breaking_until)
  WHERE breaking_until IS NOT NULL AND archived_at IS NULL;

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
--   SELECT table_name FROM information_schema.tables
--    WHERE table_schema = 'public'
--      AND table_name IN ('workflow_transitions','post_slug_tombstones',
--                         'post_updates','error_reports')
--    ORDER BY table_name;                                    -- expect 4 rows
--   SELECT column_name FROM information_schema.columns
--    WHERE table_schema='public' AND table_name='posts'
--      AND column_name IN ('archived_at','archive_reason');    -- expect 2 rows
--   SELECT pg_get_constraintdef(oid) FROM pg_constraint
--    WHERE conname='contributor_submissions_status_check';     -- expect 'scheduled'

-- ============================================================
-- 13. Outbound webhooks (Part 4.5)
-- ============================================================
CREATE TABLE IF NOT EXISTS webhook_endpoints (
  id serial PRIMARY KEY,
  url text NOT NULL,
  secret text NOT NULL,
  events text[],
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id serial PRIMARY KEY,
  endpoint_id integer NOT NULL REFERENCES webhook_endpoints(id) ON DELETE CASCADE,
  event text NOT NULL,
  status text NOT NULL,
  attempts integer NOT NULL DEFAULT 1,
  last_error text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS webhook_deliveries_endpoint_idx ON webhook_deliveries (endpoint_id, created_at DESC);

-- ============================================================
-- 14. Admin-authored drafts (Part 4.2)
-- ============================================================
-- An admin writes into the same submissions table the contributors use, so a
-- draft never touches `posts` until publishDocument() writes it.
ALTER TABLE contributor_submissions ADD COLUMN IF NOT EXISTS author_kind text NOT NULL DEFAULT 'contributor';
-- An admin draft has no contributor behind it.
ALTER TABLE contributor_submissions ALTER COLUMN contributor_id DROP NOT NULL;
CREATE INDEX IF NOT EXISTS contributor_submissions_author_kind_idx
  ON contributor_submissions (author_kind, status, updated_at DESC);
