-- contact: optional email/phone the website collects (shown only to moderators).
ALTER TABLE song_requests ADD COLUMN contact TEXT NOT NULL DEFAULT '';
-- Sessions signed out before they expired, so a copied cookie stops working at logout. Times are epoch milliseconds.
CREATE TABLE revoked_sessions (
  jti TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);
