# Library, presets, pronunciation and audit export (session 35, task 4)

All of this is in the Control Room (`cr`). Migration `010_library_presets_pronunciation_dates` (SQLite and PostgreSQL twins) adds the tables; nothing changes behaviour until it is used.

## Library search and filter
Audio library page: search box (title and description, case-insensitive, text is literal so `%` and `_` are not wildcards), category and status filters. API: `GET /api/announcements?q=&category=&status=&archived=1` (needs `library:view`). Over-long search text (more than 100 characters) or an unknown category or status is refused with 400.

## Announcement expiry
Each clip may have a **last day** (`expires_on`, `YYYY-MM-DD`, inclusive). The day is read in the station time zone, which is the random-announcement time zone (default `Asia/Kolkata`).
- Manual trigger of an expired clip: refused (409) and audited (`trigger`, status `denied`). The trigger list does not offer expired clips.
- Scheduled entry: refused at creation if its run time falls after the last day; if it falls due after the clip expired it is skipped with an audit line (`scheduled_trigger`, status `expired`).
- Random announcements: expired clips are never chosen; the audit line says how many were skipped.
- Set or clear: administrators (`library:manage`) in the library table, on upload, or when approving text-to-speech audio. API: `PATCH /api/announcements/:id {action:"expiry", expires_on:"2026-12-31" | null}`; audited as `expiry`.

## Saved destination presets
A preset is a name plus a destination (PA only, Web radio only, PA + web radio). It never carries priority. Administrators manage presets on the Announcements page (`presets:manage`); everyone who can see the library can use them. API: `GET/POST /api/presets`, `PUT/DELETE /api/presets/:id`. When `presetId` is sent to `POST /api/queue` or `POST /api/schedule` the destination comes from the server's copy of the preset; a `destination` in the same request that disagrees is refused (so an out-of-date page cannot send somewhere unexpected). Forced announcements are unchanged: same permission, same confirmation, same audit lines.

## Text-to-speech pronunciation dictionary
Whole-word, case-insensitive replacement (Hindi words work), applied **before** synthesis in one pass (no chaining). The Text-to-speech page has a "Show spoken text" preview that makes no audio and changes nothing, and a switch to turn the dictionary off for one preview. Administrators edit it (`pronunciation:manage`); operators can read it. Limits: 500 entries, word up to 60 characters, spoken form up to 120. API: `GET/POST /api/tts/pronunciations`, `DELETE /api/tts/pronunciations/:id`, `POST /api/tts/pronunciations/preview`. The `tts_preview` audit line lists which entries were applied. The text saved with an approved clip is the original text, not the spoken form.

## Audit log CSV export
Activity log page: **Download CSV** uses the filters currently on screen. `GET /api/logs/export` needs `logs:view` (operators and administrators), is rate limited (6 per minute per user) and cut at the newest 20,000 rows. The file has a UTF-8 byte-order mark so Excel shows Hindi correctly. Every cell is quoted, and any cell whose first visible character is `=`, `+`, `-`, `@`, `|` or `%` (or that starts with a tab or carriage return) gets a leading apostrophe, so a spreadsheet shows it as text instead of running it. Each export is itself audited (`log_export`, with the filters and the row count).

## Quiet dates and event days (random announcements)
Random page. Dates are calendar dates in the random-announcement time zone and cannot be in the past.
- **Quiet date:** nothing is triggered automatically all day. The held-back slot is audited once.
- **Event day:** only the listed clips may be chosen. They must still be active, ticked for random play, in an allowed category and not expired; if none qualifies, nothing plays (it does not fall back to other clips). A date that is both quiet and an event day is quiet.
- API: `GET/POST/DELETE /api/random/dates` (`random:view` to read, `random:manage` to change; audited as `random_quiet_date` and `random_event_day`). At most 400 dates in total.

## Tests
`npm run test:library` and `npm run test:library:pg` (131 checks each; they start a real `next start`, so run `npm run build` first). The three new random safeguards are tagged `SAFEGUARD:quietdate`, `SAFEGUARD:expiry` and `SAFEGUARD:eventday` in `src/lib/random.ts`; `scripts/session35-tools/mutate-library.sh` switches each off and expects `test:library` to fail.

NOT VERIFIED: nothing here has run against a real AzuraCast, Liquidsoap or a real spreadsheet program. The CSV neutralisation was checked by reading the generated file, not by opening it in Excel, LibreOffice or Google Sheets.
