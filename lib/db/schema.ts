import { pgTable, serial, text, timestamp, date, integer, boolean, jsonb, real, unique, index, uniqueIndex } from 'drizzle-orm/pg-core'
import type { AnimeScheduleInfo } from '@/lib/animeschedule'
import { relations, sql } from 'drizzle-orm'

export const creators = pgTable('creators', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  slug: text('slug').notNull().unique(),
  bio: text('bio'),
  avatarUrl: text('avatar_url'),
  facebookUrl: text('facebook_url'),
  createdAt: timestamp('created_at').defaultNow(),
})

export const series = pgTable('series', {
  id: serial('id').primaryKey(),
  creatorId: integer('creator_id')
    .notNull()
    .references(() => creators.id),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  synopsis: text('synopsis'),
  // Also the banner: there is no separate banner column (see docs/sql/series-upcoming-logos.sql).
  coverImageUrl: text('cover_image_url'),
  posterImageUrl: text('poster_image_url'),
  // 'ongoing' | 'completed' | 'upcoming'
  status: text('status').default('ongoing'),
  genre: text('genre'),
  anilistId: integer('anilist_id').unique(),
  titleChecked: boolean('title_checked').notNull().default(false),
  animescheduleSlug: text('animeschedule_slug').unique(),
  animescheduleData: jsonb('animeschedule_data').$type<AnimeScheduleInfo>(),
  animescheduleSyncedAt: timestamp('animeschedule_synced_at', { withTimezone: true }),
  createdAt: timestamp('created_at').defaultNow(),

  // Upcoming-release metadata, written by the play service (POST /api/play/anime).
  format: text('format'),
  startDate: date('start_date'),
  startYear: integer('start_year'),
  startMonth: integer('start_month'),
  season: text('season'),
  seasonYear: integer('season_year'),
  popularity: integer('popularity'),
  trailerSite: text('trailer_site'),
  trailerId: text('trailer_id'),
  episodesTotal: integer('episodes_total'),
  durationMinutes: integer('duration_minutes'),
  source: text('source'),
  // True while the series exists only because AniList announced it.
  isPlaceholder: boolean('is_placeholder').notNull().default(false),

  // TMDB identity + cached title logo (app/api/cron/series-logos).
  tmdbId: integer('tmdb_id'),
  tmdbMedia: text('tmdb_media').$type<'tv' | 'movie'>(),
  tmdbSeason: integer('tmdb_season'),
  imdbId: text('imdb_id'),
  logoPath: text('logo_path'),
  logoAspectRatio: real('logo_aspect_ratio'),
  logoWidth: integer('logo_width'),
  logoStatus: text('logo_status').$type<'found' | 'none' | 'error'>(),
  logoCheckedAt: timestamp('logo_checked_at', { withTimezone: true }),
}, (table) => [
  // The logo cron's work queue.
  index('series_logo_pending_idx').on(table.logoCheckedAt).where(sql`${table.logoPath} IS NULL`),
  index('series_status_start_date_idx').on(table.status, table.startDate),
])

/**
 * Admin "Import by AniList ID" log. The play service owns the request queue;
 * this only records what was asked for, so the admin page can list the last 20.
 */
export const animeImportLog = pgTable('anime_import_log', {
  id: serial('id').primaryKey(),
  anilistId: integer('anilist_id').notNull(),
  requestedBy: text('requested_by'),
  status: text('status').notNull().$type<'placeholder' | 'queued' | 'error'>(),
  message: text('message'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('anime_import_log_created_idx').on(table.createdAt)])

export const videos = pgTable('videos', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  contentType: text('content_type').notNull(),
  synopsis: text('synopsis'),
  posterImageUrl: text('poster_image_url'),
  coverImageUrl: text('cover_image_url'),
  thumbnailUrl: text('thumbnail_url').notNull(),
  creatorId: integer('creator_id').references(() => creators.id),
  parentSeriesId: integer('parent_series_id').references(() => series.id),
  genre: text('genre'),
  status: text('status'),
  durationSeconds: integer('duration_seconds'),
  videoPublicId: text('video_public_id'),
  videoUrl: text('video_url'),
  subtitlesUrl: text('subtitles_url'),
  playId: text('play_id').unique(),
  anilistId: integer('anilist_id').unique(),
  malId: integer('mal_id'),
  publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
  viewCount: integer('view_count').default(0),
  totalWatchMinutes: integer('total_watch_minutes').default(0),
})

export const episodes = pgTable('episodes', {
  id: serial('id').primaryKey(),
  seriesId: integer('series_id')
    .notNull()
    .references(() => series.id),
  episodeNumber: integer('episode_number').notNull(),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  synopsis: text('synopsis'),
  videoPublicId: text('video_public_id'),
  videoUrl: text('video_url'),
  thumbnailUrl: text('thumbnail_url').notNull(),
  durationSeconds: integer('duration_seconds'),
  subtitlesUrl: text('subtitles_url'),
  playId: text('play_id').unique(),
  publishedAt: timestamp('published_at', { withTimezone: true }).defaultNow().notNull(),
  viewCount: integer('view_count').default(0),
  totalWatchMinutes: integer('total_watch_minutes').default(0),
})

export const postViews = pgTable(
  'post_views',
  {
    id: serial('id').primaryKey(),
    postId: integer('post_id').notNull(),
    deviceId: text('device_id').notNull(),
    viewedAt: timestamp('viewed_at').defaultNow(),
  },
  (table) => [index('post_views_post_viewed_at_idx').on(table.postId, table.viewedAt), index('post_views_viewed_at_idx').on(table.viewedAt)],
)

export const episodeDailyViews = pgTable(
  'episode_daily_views',
  {
    id: serial('id').primaryKey(),
    episodeId: integer('episode_id').notNull().references(() => episodes.id),
    deviceId: text('device_id').notNull(),
    viewedDate: date('viewed_date').notNull().defaultNow(),
    viewedAt: timestamp('viewed_at').notNull().defaultNow(),
  },
  (table) => [
    unique('episode_daily_views_episode_device_date_unique').on(table.episodeId, table.deviceId, table.viewedDate),
    index('episode_daily_views_date_idx').on(table.viewedDate),
    index('episode_daily_views_episode_date_idx').on(table.episodeId, table.viewedDate),
  ],
)

export const episodeViews = pgTable(
  'episode_views',
  {
    id: serial('id').primaryKey(),
    episodeId: integer('episode_id')
      .notNull()
      .references(() => episodes.id),
    deviceId: text('device_id').notNull(),
    viewedAt: timestamp('viewed_at').defaultNow(),
  },
  (table) => [unique('episode_views_episode_device_unique').on(table.episodeId, table.deviceId)],
)

export const episodeWatchPings = pgTable(
  'episode_watch_pings',
  {
    id: serial('id').primaryKey(),
    episodeId: integer('episode_id')
      .notNull()
      .references(() => episodes.id),
    deviceId: text('device_id').notNull(),
    minutesWatched: integer('minutes_watched').notNull().default(1),
    lastPingAt: timestamp('last_ping_at').defaultNow(),
  },
  (table) => [unique('episode_watch_pings_episode_device_unique').on(table.episodeId, table.deviceId)],
)

// ... at the end of lib/db/schema.ts

export const commentUsers = pgTable('comment_users', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  name: text('name'),
  username: text('username').notNull().unique(),
  token: text('token').notNull().unique(),
  createdAt: timestamp('created_at').defaultNow(),
})

export const comments = pgTable('comments', {
  id: serial('id').primaryKey(),
  postSlug: text('post_slug').notNull(),
  parentId: integer('parent_id'),
  userId: integer('user_id').notNull().references(() => commentUsers.id),
  body: text('body').notNull(),
  likes: integer('likes').default(0),
  createdAt: timestamp('created_at').defaultNow(),
})

export const textAnnotations = pgTable('text_annotations', {
  id: serial('id').primaryKey(),
  postSlug: text('post_slug').notNull(),
  selectedText: text('selected_text'),
  contextHash: text('context_hash'),
  startOffset: integer('start_offset'),
  endOffset: integer('end_offset'),
  commentId: integer('comment_id').references(() => comments.id, { onDelete: 'cascade' }),
  createdAt: timestamp('created_at').defaultNow(),
})

export const reactions = pgTable('reactions', {
  id: serial('id').primaryKey(),
  commentId: integer('comment_id').notNull().references(() => comments.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => commentUsers.id),
  type: text('type').notNull(), // 'like','love','laugh','wow'
  createdAt: timestamp('created_at').defaultNow(),
}, (table) => ({
  unique: unique('reactions_comment_user_type').on(table.commentId, table.userId, table.type),
}))

export const commentLikes = pgTable('comment_likes', {
  commentId: integer('comment_id').notNull().references(() => comments.id, { onDelete: 'cascade' }),
  userId: integer('user_id').notNull().references(() => commentUsers.id),
}, (table) => ({
  unique: unique('comment_likes_comment_user').on(table.commentId, table.userId),
}))

export const activatedPosts = pgTable('activated_posts', {
  slug: text('slug').primaryKey(),
  activatedAt: timestamp('activated_at').defaultNow(),
})

export const polls = pgTable('polls', {
  id: serial('id').primaryKey(),
  title: text('title').notNull(),
  slug: text('slug').notNull().unique(),
  description: text('description'),
  status: text('status').notNull().default('DRAFT'),
  featured: boolean('featured').notNull().default(false),
  allowMultipleVotes: boolean('allow_multiple_votes').notNull().default(false),
  startsAt: timestamp('starts_at'),
  endsAt: timestamp('ends_at'),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (table) => [index('polls_status_idx').on(table.status)])

export const pollOptions = pgTable('poll_options', {
  id: serial('id').primaryKey(),
  pollId: integer('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  label: text('label').notNull(),
  description: text('description'),
  imageUrl: text('image_url'),
  imagePublicId: text('image_public_id'),
  displayOrder: integer('display_order').notNull().default(0),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at').notNull().defaultNow(),
  updatedAt: timestamp('updated_at').notNull().defaultNow(),
}, (table) => [index('poll_options_poll_order_idx').on(table.pollId, table.displayOrder)])

export const rateLimits = pgTable('rate_limits', {
  id: serial('id').primaryKey(),
  identifier: text('identifier').notNull(),
  action: text('action').notNull(),
  count: integer('count').default(1),
  windowStart: timestamp('window_start').defaultNow(),
}, (table) => [unique('rate_limits_identifier_action_unique').on(table.identifier, table.action)])

export const pollVotes = pgTable('poll_votes', {
  id: serial('id').primaryKey(),
  pollId: integer('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  optionId: integer('option_id').notNull().references(() => pollOptions.id, { onDelete: 'cascade' }),
  voterHash: text('voter_hash').notNull(),
  countryCode: text('country_code'),
  countryName: text('country_name'),
  region: text('region'),
  city: text('city'),
  timezone: text('timezone'),
  continent: text('continent'),
  deviceType: text('device_type'),
  userAgentHash: text('user_agent_hash'),
  referrer: text('referrer'),
  votedAt: timestamp('voted_at').notNull().defaultNow(),
}, (table) => [
  unique('poll_votes_poll_voter_option_unique').on(table.pollId, table.voterHash, table.optionId),
  index('poll_votes_poll_time_idx').on(table.pollId, table.votedAt),
])

export const pollViews = pgTable('poll_views', {
  id: serial('id').primaryKey(),
  pollId: integer('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  deviceId: text('device_id').notNull(),
  source: text('source'),
  sourceArticleId: integer('source_article_id'),
  viewedAt: timestamp('viewed_at').notNull().defaultNow(),
}, (table) => [index('poll_views_poll_time_idx').on(table.pollId, table.viewedAt)])

export const pollVoteSubmissions = pgTable('poll_vote_submissions', {
  id: serial('id').primaryKey(),
  pollId: integer('poll_id').notNull().references(() => polls.id, { onDelete: 'cascade' }),
  voterHash: text('voter_hash').notNull(),
  submittedAt: timestamp('submitted_at').notNull().defaultNow(),
}, (table) => [unique('poll_vote_submissions_poll_voter_unique').on(table.pollId, table.voterHash)])

// Exactly two slots (1, 2): the CHECK constraint + primary key live in
// docs/sql/announcements.sql so the database can never hold a third row.
export const siteAnnouncements = pgTable('site_announcements', {
  slot: integer('slot').primaryKey(),
  title: text('title'),
  bodyMarkdown: text('body_markdown').notNull(),
  imageUrl: text('image_url'),
  ctaLabel: text('cta_label'),
  ctaUrl: text('cta_url'),
  isActive: boolean('is_active').notNull().default(true),
  targets: text('targets').array().notNull().default(sql`'{}'::text[]`),
  // 'page' | 'site'
  seenScope: text('seen_scope').notNull().default('page'),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  revision: integer('revision').notNull().default(1),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
})

export const animeMatchCandidates = pgTable('anime_match_candidates', {
  id: serial('id').primaryKey(),
  seriesId: integer('series_id').notNull().references(() => series.id),
  candidateAnilistId: integer('candidate_anilist_id').notNull(),
  candidateTitle: text('candidate_title').notNull(),
  conflictSeriesId: integer('conflict_series_id').references(() => series.id),
  conflictReason: text('conflict_reason'),
  status: text('status').notNull().default('pending'),
  createdAt: timestamp('created_at').defaultNow(),
}, (table) => [
  unique('anime_match_candidates_series_id_unique').on(table.seriesId),
])

export const pushEvents = pgTable('push_events', {
  id: serial('id').primaryKey(),
  type: text('type').notNull(),
  contentId: integer('content_id').notNull(),
  status: text('status').notNull().default('pending'),
  attempts: integer('attempts').notNull().default(0),
  lastError: text('last_error'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
}, (table) => [uniqueIndex('push_events_type_content_unique').on(table.type, table.contentId).where(sql`type <> 'suggestion'`)])

// Relations
export const creatorsRelations = relations(creators, ({ many }) => ({
  series: many(series),
  videos: many(videos),
}))

export const seriesRelations = relations(series, ({ one, many }) => ({
  creator: one(creators, {
    fields: [series.creatorId],
    references: [creators.id],
  }),
  episodes: many(episodes),
}))

export const videosRelations = relations(videos, ({ one }) => ({
  creator: one(creators, { fields: [videos.creatorId], references: [creators.id] }),
  parentSeries: one(series, { fields: [videos.parentSeriesId], references: [series.id] }),
}))

export const episodesRelations = relations(episodes, ({ one }) => ({
  series: one(series, {
    fields: [episodes.seriesId],
    references: [series.id],
  }),
}))

// ---------------------------------------------------------------------------
// Contributor program (Phase 1). See docs/sql/contributors.sql for the DDL and
// the run order. `posts` is a raw SQL table and stays out of this file; the two
// provenance columns it gains are nullable and are not a visibility switch.
// ---------------------------------------------------------------------------

export const contributors = pgTable('contributors', {
  id: serial('id').primaryKey(),
  email: text('email').notNull().unique(),
  displayName: text('display_name').notNull(),
  slug: text('slug').notNull().unique(),
  bio: text('bio'),
  avatarUrl: text('avatar_url'),
  links: jsonb('links').$type<{ url: string; label: string }[]>().notNull().default([]),
  country: text('country'),
  status: text('status').notNull().default('active').$type<'active' | 'suspended' | 'banned'>(),
  trustLevel: integer('trust_level').notNull().default(0).$type<0 | 1 | 2>(),
  sessionVersion: integer('session_version').notNull().default(1),
  termsVersion: text('terms_version'),
  termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
  airtmEmail: text('airtm_email'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  notes: text('notes'),
}, (table) => [index('contributors_status_idx').on(table.status)])

export const contributorLoginTokens = pgTable('contributor_login_tokens', {
  id: serial('id').primaryKey(),
  tokenHash: text('token_hash').notNull().unique(),
  contributorId: integer('contributor_id').notNull().references(() => contributors.id, { onDelete: 'cascade' }),
  email: text('email').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  usedAt: timestamp('used_at', { withTimezone: true }),
  ipHash: text('ip_hash'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('contributor_login_tokens_contributor_idx').on(table.contributorId, table.createdAt)])

export const contributorSubmissions = pgTable('contributor_submissions', {
  id: serial('id').primaryKey(),
  contributorId: integer('contributor_id').notNull().references(() => contributors.id, { onDelete: 'cascade' }),
  postId: integer('post_id'),
  title: text('title').notNull().default(''),
  slug: text('slug'),
  excerpt: text('excerpt'),
  contentMd: text('content_md').notNull().default(''),
  coverImage: text('cover_image'),
  coverCredit: text('cover_credit'),
  category: text('category'),
  tags: text('tags').array().notNull().default([]),
  sources: jsonb('sources').$type<{ url: string; label: string }[]>().notNull().default([]),
  status: text('status').notNull().default('draft').$type<
    'draft' | 'submitted' | 'changes_requested' | 'approved' | 'rejected' | 'withdrawn' | 'unpublished'
  >(),
  editorNote: text('editor_note'),
  version: integer('version').notNull().default(1),
  wordCount: integer('word_count').notNull().default(0),
  similarity: jsonb('similarity').$type<unknown>(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  reviewedBy: text('reviewed_by'),
}, (table) => [
  index('contributor_submissions_contributor_status_idx').on(table.contributorId, table.status),
  index('contributor_submissions_status_submitted_idx').on(table.status, table.submittedAt),
])

export const contributorSubmissionEvents = pgTable('contributor_submission_events', {
  id: serial('id').primaryKey(),
  submissionId: integer('submission_id').notNull().references(() => contributorSubmissions.id, { onDelete: 'cascade' }),
  actorType: text('actor_type').notNull().$type<'contributor' | 'admin' | 'system'>(),
  actor: text('actor'),
  action: text('action').notNull(),
  detail: jsonb('detail').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [index('contributor_submission_events_submission_idx').on(table.submissionId, table.createdAt)])

export const postViewEvents = pgTable('post_view_events', {
  id: integer('id').primaryKey(),
  postId: integer('post_id').notNull(),
  day: date('day').notNull(),
  visitorHash: text('visitor_hash').notNull(),
  qualified: boolean('qualified').notNull().default(false),
  dwellMs: integer('dwell_ms'),
  reason: text('reason'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
}, (table) => [
  unique('post_view_events_post_day_visitor_key').on(table.postId, table.day, table.visitorHash),
  index('post_view_events_post_day_idx').on(table.postId, table.day),
])

export const postDailyQualifiedViews = pgTable('post_daily_qualified_views', {
  postId: integer('post_id').notNull(),
  day: date('day').notNull(),
  qualifiedUniques: integer('qualified_uniques').notNull().default(0),
  rawEvents: integer('raw_events').notNull().default(0),
}, (table) => [index('post_daily_qualified_views_day_idx').on(table.day)])

// TypeScript types inferred from schema
export type Creator = typeof creators.$inferSelect
export type CreatorInsert = typeof creators.$inferInsert
export type Series = typeof series.$inferSelect
export type SeriesInsert = typeof series.$inferInsert
export type Episode = typeof episodes.$inferSelect
export type EpisodeInsert = typeof episodes.$inferInsert
export type Video = typeof videos.$inferSelect
export type VideoInsert = typeof videos.$inferInsert
export type PostView = typeof postViews.$inferSelect
export type PostViewInsert = typeof postViews.$inferInsert
export type EpisodeView = typeof episodeViews.$inferSelect
export type EpisodeViewInsert = typeof episodeViews.$inferInsert
export type EpisodeWatchPing = typeof episodeWatchPings.$inferSelect
export type EpisodeWatchPingInsert = typeof episodeWatchPings.$inferInsert
export type AnimeMatchCandidate = typeof animeMatchCandidates.$inferSelect
export type AnimeMatchCandidateInsert = typeof animeMatchCandidates.$inferInsert
export type Contributor = typeof contributors.$inferSelect
export type ContributorInsert = typeof contributors.$inferInsert
export type ContributorSubmission = typeof contributorSubmissions.$inferSelect
export type ContributorSubmissionInsert = typeof contributorSubmissions.$inferInsert
export type ContributorSubmissionEvent = typeof contributorSubmissionEvents.$inferSelect
export type PostViewEvent = typeof postViewEvents.$inferSelect
export type PostDailyQualifiedViews = typeof postDailyQualifiedViews.$inferSelect
