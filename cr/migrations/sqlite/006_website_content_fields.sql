-- Structured fields the public website needs (session 11). All plain text, validated by the API (src/lib/content.ts).
-- shows.schedule_text format: "Mon-Fri 08:00-09:00; Sat 21:00-23:00" (parsed into slots by /api/website/content).
-- social format: "Label https://url; Label2 https://url2". rj_slug / show_slug point at rjs.slug / shows.slug.
ALTER TABLE shows ADD COLUMN rj_slug TEXT NOT NULL DEFAULT '';
ALTER TABLE shows ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE shows ADD COLUMN social TEXT NOT NULL DEFAULT '';
ALTER TABLE rjs ADD COLUMN social TEXT NOT NULL DEFAULT '';
ALTER TABLE podcasts ADD COLUMN show_slug TEXT NOT NULL DEFAULT '';
ALTER TABLE podcasts ADD COLUMN rj_slug TEXT NOT NULL DEFAULT '';
ALTER TABLE podcasts ADD COLUMN category TEXT NOT NULL DEFAULT '';
ALTER TABLE podcasts ADD COLUMN published_on TEXT NOT NULL DEFAULT '';
ALTER TABLE podcasts ADD COLUMN duration_sec TEXT NOT NULL DEFAULT '';
