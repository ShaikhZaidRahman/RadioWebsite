-- Cross-process rate limiting (B) and login lockout/backoff (C). Times are epoch milliseconds.
CREATE TABLE rate_hits (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  bucket TEXT NOT NULL,
  ts INTEGER NOT NULL
);
CREATE INDEX idx_rate_bucket_ts ON rate_hits(bucket, ts);
CREATE TABLE login_failures (
  subject TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  locked_until INTEGER NOT NULL DEFAULT 0,
  last_at INTEGER NOT NULL
);
