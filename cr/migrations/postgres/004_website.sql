-- PostgreSQL twin of migrations/sqlite/004_website.sql (checked by scripts/schema-parity.ts).
-- Website contract (E): public-site content (admin-managed) and song requests (submitted by the website backend, moderated by operators).
CREATE TABLE shows (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  schedule_text TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  updated_at TEXT NOT NULL
);
CREATE TABLE rjs (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  bio TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  updated_at TEXT NOT NULL
);
CREATE TABLE podcasts (
  id BIGSERIAL PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  url TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'published' CHECK (status IN ('published','hidden')),
  updated_at TEXT NOT NULL
);
CREATE TABLE song_requests (
  id BIGSERIAL PRIMARY KEY,
  song TEXT NOT NULL,
  artist TEXT NOT NULL DEFAULT '',
  requester_name TEXT NOT NULL DEFAULT '',
  message TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected','played')),
  created_at TEXT NOT NULL,
  moderated_by TEXT,
  moderated_at TEXT,
  note TEXT
);
CREATE INDEX idx_song_requests_status ON song_requests(status, id);
