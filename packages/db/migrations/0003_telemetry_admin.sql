-- Admin role grants (kept separate from Better Auth core "user" table)
CREATE TABLE IF NOT EXISTS admin_grants (
  user_id TEXT NOT NULL PRIMARY KEY REFERENCES "user" ("id") ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'admin',
  granted_at INTEGER NOT NULL
);

-- Client & runtime telemetry events (engine timings/errors, TTS failures, page views, actions)
CREATE TABLE IF NOT EXISTS telemetry_events (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  event_type TEXT NOT NULL,
  level TEXT NOT NULL DEFAULT 'info',
  name TEXT NOT NULL,
  route TEXT,
  meta_json TEXT,
  user_agent TEXT,
  viewport TEXT,
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_telemetry_created ON telemetry_events(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_type_level ON telemetry_events(event_type, level, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_telemetry_user ON telemetry_events(user_id, created_at DESC);

-- Live user feedback submitted from the web app / PWA
CREATE TABLE IF NOT EXISTS user_feedback (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  category TEXT NOT NULL DEFAULT 'general',
  rating INTEGER,
  message TEXT NOT NULL,
  route TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_feedback_status_created ON user_feedback(status, created_at DESC);
