-- PostgreSQL twin of migrations/sqlite/010_library_presets_pronunciation_dates.sql (see that file for the meaning of each object).
ALTER TABLE announcements ADD COLUMN expires_on TEXT;
CREATE TABLE destination_presets (
  id BIGSERIAL PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  destination TEXT NOT NULL CHECK (destination IN ('PA_ONLY','WEB_ONLY','BOTH')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE pronunciations (
  id BIGSERIAL PRIMARY KEY,
  word TEXT NOT NULL UNIQUE,
  spoken TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE random_quiet_dates (
  date TEXT PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE random_event_days (
  id BIGSERIAL PRIMARY KEY,
  date TEXT NOT NULL,
  announcement_id BIGINT NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (date, announcement_id)
);
