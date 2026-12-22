CREATE TABLE rate_hits (
  id BIGSERIAL PRIMARY KEY,
  bucket TEXT NOT NULL,
  ts BIGINT NOT NULL
);
CREATE INDEX idx_rate_bucket_ts ON rate_hits(bucket, ts);
CREATE TABLE login_failures (
  subject TEXT PRIMARY KEY,
  failures INTEGER NOT NULL,
  locked_until BIGINT NOT NULL DEFAULT 0,
  last_at BIGINT NOT NULL
);
