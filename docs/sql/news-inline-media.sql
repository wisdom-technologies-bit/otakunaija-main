-- =============================================================================
-- OtakuNaija news: in-article pictures and video
-- Run this ONCE in the Neon SQL editor. Idempotent: running it twice is safe.
--
-- Optional by design. Without it the pipeline publishes exactly as it does
-- today: the media write is best-effort and logged, and every reader treats a
-- missing column as "this post has no in-body media". Nothing is lost either,
-- because a post published before this runs simply has no media to show.
-- =============================================================================

ALTER TABLE posts ADD COLUMN IF NOT EXISTS inline_media jsonb;

COMMENT ON COLUMN posts.inline_media IS
  'Rewritten news posts only. Array of {kind, src, provider?, id?, alt?, caption?, credit?, afterChunk}. afterChunk is the 1-based paragraph the item follows. Images are Cloudinary URLs; videos are YouTube ids, never iframe HTML.';

-- No index: the column is read with the row it belongs to, never filtered on.
