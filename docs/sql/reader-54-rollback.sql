
-- Part 4.5
DROP TABLE IF EXISTS webhook_deliveries;
DROP TABLE IF EXISTS webhook_endpoints;

-- Part 4.2
DROP INDEX IF EXISTS contributor_submissions_author_kind_idx;
ALTER TABLE contributor_submissions DROP COLUMN IF EXISTS author_kind;
