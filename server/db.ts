import Database from 'better-sqlite3';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
fs.mkdirSync(dataDir, { recursive: true });

export const DB_PATH = path.join(dataDir, 'livechess.db');
export const DATA_DIR = dataDir;

export const sqlite = new Database(DB_PATH);
sqlite.pragma('journal_mode = WAL');
sqlite.pragma('foreign_keys = ON');

// App tables (Better Auth manages its own user/session/account/verification tables)
sqlite.exec(`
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
`);

// Safe migration: add optional weakness category tag on blunder_drills
try {
  sqlite.exec('ALTER TABLE blunder_drills ADD COLUMN category TEXT');
} catch {
  /* column already exists */
}

export const AVATAR_DIR = path.join(dataDir, 'avatars');
fs.mkdirSync(AVATAR_DIR, { recursive: true });
