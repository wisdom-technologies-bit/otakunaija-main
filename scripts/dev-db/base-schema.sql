-- =============================================================================
-- LOCAL DEVELOPMENT ONLY - base tables for scripts/dev-db
--
-- This file is NOT deployed and is never run against production. The production
-- database predates this repo's docs/sql files: `posts`, `series`, `episodes`
-- and friends were created by hand. The local harness needs their shape so the
-- real app can run against a local PostgreSQL (Part D of the writing-studio
-- brief).
--
-- Column lists mirror lib/db/schema.ts and every `SELECT * FROM posts` consumer
-- (lib/posts.ts, lib/admin-queries.ts, lib/contributors/publish.ts,
-- lib/news/store.ts). Extra unused columns are deliberately omitted: the app
-- reads by name, never by position.
--
-- Run order is handled by scripts/dev-db/setup.sh:
--   1. base-schema.sql (this file)
--   2. docs/sql/contributors.sql, newsletter.sql, news-automation.sql,
--      announcements.sql, upcoming-anime.sql, series-upcoming-logos.sql,
--      studio-51.sql
--   3. seed.sql
-- =============================================================================

-- ---------------------------------------------------------------------------
-- posts (public articles; `content` is markdown, `content_json` added by
-- docs/sql/studio-51.sql)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS posts (
  id             serial       PRIMARY KEY,
  slug           text         NOT NULL UNIQUE,
  title          text         NOT NULL,
  excerpt        text         NOT NULL DEFAULT '',
  content        text         NOT NULL DEFAULT '',
  cover_image    text,
  category       text         NOT NULL DEFAULT 'News',
  author         text         NOT NULL DEFAULT 'OtakuNaija Team',
  tags           text[],
  featured       boolean      NOT NULL DEFAULT false,
  trending       boolean      NOT NULL DEFAULT false,
  views          integer      NOT NULL DEFAULT 0,
  read_time      integer      NOT NULL DEFAULT 5,
  source_name    text,
  source_url     text,
  contributor_id integer,
  submission_id  integer,
  published_at   timestamptz  NOT NULL DEFAULT now(),
  created_at     timestamptz  NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS posts_published_at_idx ON posts (published_at DESC);
CREATE INDEX IF NOT EXISTS posts_featured_idx ON posts (featured) WHERE featured = true;
CREATE INDEX IF NOT EXISTS posts_trending_idx ON posts (trending) WHERE trending = true;

-- ---------------------------------------------------------------------------
-- creators / series / videos / episodes (player surface; kept minimal)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS creators (
  id          serial      PRIMARY KEY,
  name        text        NOT NULL,
  slug        text        NOT NULL UNIQUE,
  bio         text,
  avatar_url  text,
  facebook_url text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS series (
  id                     serial      PRIMARY KEY,
  creator_id             integer     NOT NULL REFERENCES creators (id),
  title                  text        NOT NULL,
  slug                   text        NOT NULL UNIQUE,
  synopsis               text,
  cover_image_url        text,
  poster_image_url       text,
  status                 text        NOT NULL DEFAULT 'ongoing',
  genre                  text,
  anilist_id             integer     UNIQUE,
  title_checked          boolean     NOT NULL DEFAULT false,
  animeschedule_slug     text        UNIQUE,
  animeschedule_data     jsonb,
  animeschedule_synced_at timestamptz,
  created_at             timestamptz NOT NULL DEFAULT now(),
  format                 text,
  start_date             date,
  start_year             integer,
  start_month            integer,
  season                 text,
  season_year            integer,
  popularity             integer,
  trailer_site           text,
  trailer_id             text,
  episodes_total         integer,
  duration_minutes       integer,
  source                 text,
  is_placeholder         boolean     NOT NULL DEFAULT false,
  tmdb_id                integer,
  tmdb_media             text,
  tmdb_season            integer,
  imdb_id                text,
  logo_path              text,
  logo_aspect_ratio      real,
  logo_width             integer,
  logo_status            text,
  logo_checked_at        timestamptz
);

CREATE TABLE IF NOT EXISTS videos (
  id                  serial      PRIMARY KEY,
  title               text        NOT NULL,
  slug                text        NOT NULL UNIQUE,
  content_type        text        NOT NULL,
  synopsis            text,
  poster_image_url    text,
  cover_image_url     text,
  thumbnail_url       text        NOT NULL,
  creator_id          integer     REFERENCES creators (id),
  parent_series_id    integer     REFERENCES series (id),
  genre               text,
  status              text,
  duration_seconds    integer,
  video_public_id     text,
  video_url           text,
  subtitles_url       text,
  play_id             text UNIQUE,
  anilist_id          integer UNIQUE,
  mal_id              integer,
  published_at        timestamptz NOT NULL DEFAULT now(),
  view_count          integer     NOT NULL DEFAULT 0,
  total_watch_minutes integer     NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS episodes (
  id                  serial      PRIMARY KEY,
  series_id           integer     NOT NULL REFERENCES series (id),
  episode_number      integer     NOT NULL,
  title               text        NOT NULL,
  slug                text        NOT NULL UNIQUE,
  synopsis            text,
  video_public_id     text,
  video_url           text,
  thumbnail_url       text        NOT NULL,
  duration_seconds    integer,
  subtitles_url       text,
  play_id             text UNIQUE,
  published_at        timestamptz NOT NULL DEFAULT now(),
  view_count          integer     NOT NULL DEFAULT 0,
  total_watch_minutes integer     NOT NULL DEFAULT 0
);

-- ---------------------------------------------------------------------------
-- legacy view counter + comments + polls (read by public pages)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS post_views (
  id         serial      PRIMARY KEY,
  post_id    integer     NOT NULL,
  device_id  text        NOT NULL,
  viewed_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS post_views_post_viewed_at_idx ON post_views (post_id, viewed_at);

CREATE TABLE IF NOT EXISTS comment_users (
  id         serial      PRIMARY KEY,
  email      text        NOT NULL UNIQUE,
  name       text,
  username   text        NOT NULL UNIQUE,
  token      text        NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS comments (
  id         serial      PRIMARY KEY,
  post_slug  text        NOT NULL,
  parent_id  integer,
  user_id    integer     NOT NULL REFERENCES comment_users (id),
  body       text        NOT NULL,
  likes      integer     NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS reactions (
  id         serial      PRIMARY KEY,
  comment_id integer     NOT NULL REFERENCES comments (id) ON DELETE CASCADE,
  user_id    integer     NOT NULL REFERENCES comment_users (id),
  type       text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (comment_id, user_id, type)
);

CREATE TABLE IF NOT EXISTS text_annotations (
  id            serial      PRIMARY KEY,
  post_slug     text        NOT NULL,
  selected_text text,
  context_hash  text,
  start_offset  integer,
  end_offset    integer,
  comment_id    integer     REFERENCES comments (id) ON DELETE CASCADE,
  created_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS activated_posts (
  slug         text        PRIMARY KEY,
  activated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS polls (
  id                  serial      PRIMARY KEY,
  title               text        NOT NULL,
  slug                text        NOT NULL UNIQUE,
  description         text,
  status              text        NOT NULL DEFAULT 'DRAFT',
  featured            boolean     NOT NULL DEFAULT false,
  allow_multiple_votes boolean    NOT NULL DEFAULT false,
  starts_at           timestamptz,
  ends_at             timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS poll_options (
  id              serial      PRIMARY KEY,
  poll_id         integer     NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
  label           text        NOT NULL,
  description     text,
  image_url       text,
  image_public_id text,
  display_order   integer     NOT NULL DEFAULT 0,
  is_active       boolean     NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS poll_votes (
  id              serial      PRIMARY KEY,
  poll_id         integer     NOT NULL REFERENCES polls (id) ON DELETE CASCADE,
  option_id       integer     NOT NULL REFERENCES poll_options (id) ON DELETE CASCADE,
  voter_hash      text        NOT NULL,
  country_code    text,
  country_name    text,
  region          text,
  city            text,
  timezone        text,
  continent       text,
  device_type     text,
  user_agent_hash text,
  referrer        text,
  voted_at        timestamptz NOT NULL DEFAULT now(),
  UNIQUE (poll_id, voter_hash, option_id)
);

CREATE TABLE IF NOT EXISTS rate_limits (
  id           serial      PRIMARY KEY,
  identifier   text        NOT NULL,
  action       text        NOT NULL,
  count        integer     NOT NULL DEFAULT 1,
  window_start timestamptz NOT NULL DEFAULT now(),
  UNIQUE (identifier, action)
);

-- ---------------------------------------------------------------------------
-- subscribers / contact messages / AniList match queue
-- (docs/sql/newsletter.sql creates newsletter_* but not `subscribers`)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS subscribers (
  id           serial      PRIMARY KEY,
  email        text        NOT NULL UNIQUE,
  status       text        NOT NULL DEFAULT 'active',
  token        text,
  prefs        jsonb       NOT NULL DEFAULT '{}'::jsonb,
  last_issue_id integer,
  last_sent_at timestamptz,
  subscribed_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contact_messages (
  id         serial      PRIMARY KEY,
  name       text        NOT NULL,
  email      text        NOT NULL,
  subject    text,
  message    text        NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS anime_match_candidates (
  id                  serial      PRIMARY KEY,
  series_id           integer     NOT NULL REFERENCES series (id) ON DELETE CASCADE,
  candidate_anilist_id integer    NOT NULL,
  candidate_title     text        NOT NULL,
  conflict_series_id  integer     REFERENCES series (id) ON DELETE SET NULL,
  conflict_reason     text,
  status              text        NOT NULL DEFAULT 'pending',
  created_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS anime_import_log (
  id           serial      PRIMARY KEY,
  anilist_id   integer     NOT NULL,
  requested_by text,
  status       text        NOT NULL,
  message      text,
  created_at   timestamptz NOT NULL DEFAULT now()
);
