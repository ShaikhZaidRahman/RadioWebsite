-- Random announcements (automatic triggering). EVERYTHING here defaults to OFF: a fresh or migrated database never triggers anything by itself.
-- One settings row (id = 1). Times of day are 'HH:MM' in `timezone` (an IANA name). next_due_at / last_trigger_at are epoch milliseconds.
CREATE TABLE random_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  paused INTEGER NOT NULL DEFAULT 0 CHECK (paused IN (0,1)),
  timezone TEXT NOT NULL DEFAULT 'UTC',
  allowed_from TEXT NOT NULL DEFAULT '09:00',
  allowed_to TEXT NOT NULL DEFAULT '21:00',
  min_gap_minutes INTEGER NOT NULL DEFAULT 30,
  max_gap_minutes INTEGER NOT NULL DEFAULT 60,
  allow_during_live_dj INTEGER NOT NULL DEFAULT 0 CHECK (allow_during_live_dj IN (0,1)),
  next_due_at INTEGER NOT NULL DEFAULT 0,
  last_trigger_at INTEGER NOT NULL DEFAULT 0,
  last_announcement_id INTEGER,
  last_skip_reason TEXT,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
INSERT INTO random_settings (id) VALUES (1);
-- Per category: may its clips be chosen at all, and WHERE they may play (the only destination an automatic trigger can use for that category).
CREATE TABLE random_categories (
  category TEXT PRIMARY KEY,
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  destination TEXT NOT NULL DEFAULT 'WEB_ONLY' CHECK (destination IN ('PA_ONLY','WEB_ONLY','BOTH'))
);
-- A clip is only ever chosen if somebody ticked it for random play (in addition to its category being enabled).
ALTER TABLE announcements ADD COLUMN random_enabled INTEGER NOT NULL DEFAULT 0 CHECK (random_enabled IN (0,1));
