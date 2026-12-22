-- Random announcements: the station is in India, so the default time zone is Asia/Kolkata instead of UTC.
-- Only an UNTOUCHED settings row is changed (still 'UTC', feature off, never saved by anyone). A row an administrator has saved is never modified.
-- The column DEFAULT in 007 stays 'UTC' on purpose (changing a default needs a table rebuild on SQLite); row id = 1 is always created by 007, so the default is never used.
UPDATE random_settings SET timezone = 'Asia/Kolkata' WHERE id = 1 AND timezone = 'UTC' AND enabled = 0 AND updated_by = '';
