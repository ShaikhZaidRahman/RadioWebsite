-- Background worker support. Kept portable (also applied to PostgreSQL in the B step).
-- dispatched_at: set when the engine ACCEPTED the item. A 'playing' row with dispatched_at NULL means a worker
-- claimed it and may have died before telling the engine; the next worker re-sends it (the engine ignores duplicates).
ALTER TABLE queue ADD COLUMN dispatched_at TEXT;
-- Single-row-per-name lease so only one worker advances the queue at a time. Times are epoch milliseconds.
CREATE TABLE worker_lease (
  name TEXT PRIMARY KEY,
  holder TEXT NOT NULL,
  expires_at INTEGER NOT NULL,
  beat_at INTEGER NOT NULL
);
