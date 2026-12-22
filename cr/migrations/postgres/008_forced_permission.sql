-- Forced-announcement accountability: forcing is a per-user permission, not a role right.
-- Default: administrators only. Existing administrators keep it; existing operators lose it until an administrator grants it.
ALTER TABLE users ADD COLUMN can_force INTEGER NOT NULL DEFAULT 0 CHECK (can_force IN (0,1));
UPDATE users SET can_force = 1 WHERE role = 'admin';
-- Who created a schedule entry, so a forced entry can be re-checked against that user's CURRENT permission when it falls due.
ALTER TABLE schedule ADD COLUMN created_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL;
