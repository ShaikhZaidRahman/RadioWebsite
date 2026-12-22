-- Session 37 (task 7): separate emergency audio path to the PA. Additive and inert: a migrated database has the path OFF and no clip chosen.
-- One settings row (id = 1). `enabled` is the administrator's switch (default 0 = off). The path also needs Liquidsoap's own switch and token (docs/EMERGENCY_OUTPUT.md).
CREATE TABLE emergency_settings (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0,1)),
  announcement_id INTEGER REFERENCES announcements(id) ON DELETE SET NULL,
  updated_by TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT ''
);
INSERT INTO emergency_settings (id) VALUES (1);
-- One row per activation. `state`: active until stopped or confirmed finished; lost = contact with the engine was lost before an end was confirmed.
CREATE TABLE emergency_events (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  announcement_id INTEGER,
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
