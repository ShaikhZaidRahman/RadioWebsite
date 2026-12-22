-- Desk microphone: which RJs may use it (set by an operator or administrator). Off for everyone until granted.
ALTER TABLE users ADD COLUMN can_mic INTEGER NOT NULL DEFAULT 0;
