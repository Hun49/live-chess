-- Better Auth D1-backed rate limiting table (Kysely sqlite camelCase schema)
CREATE TABLE IF NOT EXISTS "rateLimit" (
  "id" text NOT NULL PRIMARY KEY,
  "key" text NOT NULL UNIQUE,
  "count" integer NOT NULL,
  "lastRequest" integer NOT NULL
);

-- Atomic API-level fixed-window rate limiting buckets (per IP or user)
CREATE TABLE IF NOT EXISTS api_rate_limit (
  key TEXT NOT NULL PRIMARY KEY,
  count INTEGER NOT NULL,
  reset_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_api_rate_limit_reset ON api_rate_limit(reset_at);
