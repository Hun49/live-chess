-- Better Auth core + anonymous plugin tables (SQLite / D1)
CREATE TABLE IF NOT EXISTS "user" (
  "id" text NOT NULL PRIMARY KEY,
  "name" text NOT NULL,
  "email" text NOT NULL UNIQUE,
  "emailVerified" integer NOT NULL,
  "image" text,
  "createdAt" date NOT NULL,
  "updatedAt" date NOT NULL,
  "isAnonymous" integer
);

CREATE TABLE IF NOT EXISTS "session" (
  "id" text NOT NULL PRIMARY KEY,
  "expiresAt" date NOT NULL,
  "token" text NOT NULL UNIQUE,
  "createdAt" date NOT NULL,
  "updatedAt" date NOT NULL,
  "ipAddress" text,
  "userAgent" text,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE
);

CREATE TABLE IF NOT EXISTS "account" (
  "id" text NOT NULL PRIMARY KEY,
  "accountId" text NOT NULL,
  "providerId" text NOT NULL,
  "userId" text NOT NULL REFERENCES "user" ("id") ON DELETE CASCADE,
  "accessToken" text,
  "refreshToken" text,
  "idToken" text,
  "accessTokenExpiresAt" date,
  "refreshTokenExpiresAt" date,
  "scope" text,
  "password" text,
  "createdAt" date NOT NULL,
  "updatedAt" date NOT NULL
);

CREATE TABLE IF NOT EXISTS "verification" (
  "id" text NOT NULL PRIMARY KEY,
  "identifier" text NOT NULL,
  "value" text NOT NULL,
  "expiresAt" date NOT NULL,
  "createdAt" date NOT NULL,
  "updatedAt" date NOT NULL
);

CREATE INDEX IF NOT EXISTS "session_userId_idx" ON "session" ("userId");
CREATE INDEX IF NOT EXISTS "account_userId_idx" ON "account" ("userId");
CREATE INDEX IF NOT EXISTS "verification_identifier_idx" ON "verification" ("identifier");

-- Live Chess app tables
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  pgn TEXT NOT NULL,
  result TEXT,
  user_color TEXT,
  band_id TEXT,
  band_label TEXT,
  summary TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_games_user_created ON games(user_id, created_at DESC);

CREATE TABLE IF NOT EXISTS chesscom_profiles (
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  display_name TEXT NOT NULL,
  is_main INTEGER NOT NULL DEFAULT 0,
  avatar_url TEXT,
  rating_rapid INTEGER,
  rating_blitz INTEGER,
  rating_bullet INTEGER,
  last_synced_at INTEGER,
  backfill_done INTEGER NOT NULL DEFAULT 0,
  backfill_cursor INTEGER NOT NULL DEFAULT 0,
  archives_json TEXT,
  PRIMARY KEY (user_id, username)
);

CREATE TABLE IF NOT EXISTS chesscom_archives (
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  archive_url TEXT NOT NULL,
  fetched_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, username, archive_url)
);

CREATE TABLE IF NOT EXISTS chesscom_games (
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  game_id TEXT NOT NULL,
  url TEXT NOT NULL,
  end_time INTEGER NOT NULL,
  time_class TEXT,
  time_control TEXT,
  rated INTEGER,
  white_username TEXT,
  white_rating INTEGER,
  white_result TEXT,
  black_username TEXT,
  black_rating INTEGER,
  black_result TEXT,
  result TEXT,
  pgn TEXT NOT NULL,
  PRIMARY KEY (user_id, username, game_id)
);
CREATE INDEX IF NOT EXISTS idx_cc_games_user_time ON chesscom_games(user_id, username, end_time DESC);

CREATE TABLE IF NOT EXISTS opening_progress (
  user_id TEXT NOT NULL,
  opening_key TEXT NOT NULL,
  eco TEXT,
  name TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  best_streak INTEGER NOT NULL DEFAULT 0,
  mastered INTEGER NOT NULL DEFAULT 0,
  last_practiced_at INTEGER,
  PRIMARY KEY (user_id, opening_key)
);

CREATE TABLE IF NOT EXISTS blunder_drills (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  game_id TEXT,
  source TEXT NOT NULL,
  title TEXT NOT NULL,
  ply INTEGER NOT NULL,
  fen_before TEXT NOT NULL,
  played_san TEXT NOT NULL,
  played_uci TEXT NOT NULL,
  best_san TEXT NOT NULL,
  best_uci TEXT NOT NULL,
  color TEXT NOT NULL,
  classification TEXT NOT NULL,
  win_loss REAL NOT NULL,
  opening_name TEXT,
  category TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  correct INTEGER NOT NULL DEFAULT 0,
  streak INTEGER NOT NULL DEFAULT 0,
  mastered INTEGER NOT NULL DEFAULT 0,
  next_due_at INTEGER NOT NULL,
  last_practiced_at INTEGER,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_drills_user_due ON blunder_drills(user_id, mastered, next_due_at ASC);

CREATE TABLE IF NOT EXISTS weakness_scans (
  user_id TEXT NOT NULL,
  username TEXT NOT NULL,
  target_count INTEGER NOT NULL DEFAULT 100,
  scanned_ids_json TEXT NOT NULL DEFAULT '[]',
  report_json TEXT NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (user_id, username)
);
