-- =============================================================================
-- Similar articles by vector (pgvector)
-- Run ONCE in the Neon SQL editor, after docs/sql/news-automation.sql.
-- Idempotent: running it twice is harmless.
--
-- Neon supports pgvector on every plan, so this costs nothing extra. If the
-- extension cannot be installed, lib/related.ts detects that and keeps using
-- the Postgres full-text path, so the site never breaks.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS vector;

-- 384 dimensions matches lib/blog/embeddings.ts (EMBEDDING_DIMENSIONS).
-- Change both together, and re-run the embeddings backfill if you do.
ALTER TABLE posts ADD COLUMN IF NOT EXISTS embedding vector(384);

-- Cosine distance is the operator used by the query (<=>).
-- ivfflat needs ANALYZE data to be useful; lists=100 is fine for thousands of
-- rows and can be raised later without changing the query.
CREATE INDEX IF NOT EXISTS posts_embedding_idx
  ON posts USING ivfflat (embedding vector_cosine_ops)
  WITH (lists = 100);
