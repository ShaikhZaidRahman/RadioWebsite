-- Session 35 (task 4). Everything here is additive and inert until used: a migrated database behaves exactly as before.
-- Last day on which a clip may be played, 'YYYY-MM-DD' in the station time zone (random_settings.timezone), inclusive. NULL = never expires.
ALTER TABLE announcements ADD COLUMN expires_on TEXT;
-- Saved destination presets (administrator manages). A preset only stores WHERE; priority and forcing are never part of a preset.
CREATE TABLE destination_presets (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  destination TEXT NOT NULL CHECK (destination IN ('PA_ONLY','WEB_ONLY','BOTH')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
-- Text-to-speech pronunciation dictionary: `word` (stored lower case) is replaced by `spoken` before synthesis.
CREATE TABLE pronunciations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  word TEXT NOT NULL UNIQUE,
  spoken TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
-- Random announcements: dates (YYYY-MM-DD, station time zone) on which nothing is triggered automatically.
CREATE TABLE random_quiet_dates (
  date TEXT PRIMARY KEY,
  note TEXT NOT NULL DEFAULT '',
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
-- Random announcements: on an event day only the listed clips may be chosen (they must still be active, ticked, in an enabled category and not expired).
CREATE TABLE random_event_days (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  announcement_id INTEGER NOT NULL REFERENCES announcements(id) ON DELETE CASCADE,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  UNIQUE (date, announcement_id)
);
