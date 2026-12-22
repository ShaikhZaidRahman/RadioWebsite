-- Optional picture for website content: a random file name under <DATA_DIR>/images/, '' when none.
ALTER TABLE shows ADD COLUMN image TEXT NOT NULL DEFAULT '';
ALTER TABLE rjs ADD COLUMN image TEXT NOT NULL DEFAULT '';
ALTER TABLE podcasts ADD COLUMN image TEXT NOT NULL DEFAULT '';
