-- PostgreSQL twin of migrations/sqlite/002_worker.sql. Lease times are epoch milliseconds, hence BIGINT (INTEGER is 32-bit here).
ALTER TABLE queue ADD COLUMN dispatched_at TEXT;
CREATE TABLE worker_lease (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expires_at BIGINT NOT NULL,
  beat_at BIGINT NOT NULL
);
