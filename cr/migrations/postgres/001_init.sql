-- PostgreSQL twin of migrations/sqlite/001_init.sql. Same tables and column names; only the types differ.
-- Timestamps stay ISO-8601 TEXT on purpose: the app compares and sorts them as strings in both databases.
-- scripts/schema-parity.ts fails if the two directories drift apart.
CREATE TABLE users (
  id BIGSERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operator','rj')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE announcements (
  id BIGSERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes BIGINT NOT NULL,
  duration_sec DOUBLE PRECISION,
  status TEXT NOT NULL CHECK (status IN ('draft','active','archived')),
  source TEXT NOT NULL CHECK (source IN ('upload','tts','sample')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE queue (
  id BIGSERIAL PRIMARY KEY,
  announcement_id BIGINT REFERENCES announcements(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  destination TEXT NOT NULL CHECK (destination IN ('PA_ONLY','WEB_ONLY','BOTH')),
  priority TEXT NOT NULL CHECK (priority IN ('normal','priority')),
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','playing','completed','cancelled','failed')),
  result TEXT,
  duration_sec DOUBLE PRECISION NOT NULL DEFAULT 8,
  mode TEXT NOT NULL CHECK (mode IN ('simulated','live')),
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX idx_queue_status ON queue(status);
CREATE TABLE schedule (
  id BIGSERIAL PRIMARY KEY,
  announcement_id BIGINT REFERENCES announcements(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  destination TEXT NOT NULL CHECK (destination IN ('PA_ONLY','WEB_ONLY','BOTH')),
  priority TEXT NOT NULL CHECK (priority IN ('normal','priority')),
  run_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled','queued','cancelled','skipped'))
);
CREATE TABLE activity_log (
  id BIGSERIAL PRIMARY KEY,
  ts TEXT NOT NULL,
  operator TEXT NOT NULL,
  action TEXT NOT NULL,
  announcement_title TEXT,
  destination TEXT,
  priority TEXT,
  status TEXT NOT NULL,
  detail TEXT
);
CREATE INDEX idx_log_ts ON activity_log(ts);
