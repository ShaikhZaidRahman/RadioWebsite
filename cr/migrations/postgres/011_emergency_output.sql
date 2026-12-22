-- PostgreSQL twin of migrations/sqlite/011_emergency_output.sql (see that file for the meaning of each object).
CREATE TABLE emergency_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  announcement_id BIGINT REFERENCES announcements(id) ON DELETE SET NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
INSERT INTO emergency_settings (id) VALUES (1);
CREATE TABLE emergency_events (
  id BIGSERIAL PRIMARY KEY,
  announcement_id BIGINT,
  title TEXT NOT NULL,
  started_by TEXT NOT NULL,
  started_at TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('simulated','live')),
  state TEXT NOT NULL CHECK (state IN ('active','stopped','completed','lost')),
  ended_at TEXT,
  ended_by TEXT,
  result TEXT
);
CREATE INDEX idx_emergency_events_state ON emergency_events(state);
