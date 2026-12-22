CREATE TABLE users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('admin','operator','rj')),
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE announcements (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category TEXT NOT NULL DEFAULT 'General',
  filename TEXT NOT NULL,
  mime TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  duration_sec REAL,
  status TEXT NOT NULL CHECK (status IN ('draft','active','archived')),
  source TEXT NOT NULL CHECK (source IN ('upload','tts','sample')),
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE TABLE queue (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  announcement_id INTEGER REFERENCES announcements(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  destination TEXT NOT NULL CHECK (destination IN ('PA_ONLY','WEB_ONLY','BOTH')),
  priority TEXT NOT NULL CHECK (priority IN ('normal','priority')),
  requested_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('pending','playing','completed','cancelled','failed')),
  result TEXT,
  duration_sec REAL NOT NULL DEFAULT 8,
  mode TEXT NOT NULL CHECK (mode IN ('simulated','live')),
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX idx_queue_status ON queue(status);
CREATE TABLE schedule (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  announcement_id INTEGER REFERENCES announcements(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  destination TEXT NOT NULL CHECK (destination IN ('PA_ONLY','WEB_ONLY','BOTH')),
  priority TEXT NOT NULL CHECK (priority IN ('normal','priority')),
  run_at TEXT NOT NULL,
  created_by TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('scheduled','queued','cancelled','skipped'))
);
CREATE TABLE activity_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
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
