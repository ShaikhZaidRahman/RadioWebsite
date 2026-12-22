# Next session: iLEAD Radio, part 15 (third attempt): finish and VERIFY

Attached: the zip (cr = Control Room, college-radio = public website). Read ONLY the top block of cr/HANDOFF.md (Part 15, second attempt), then this file. Plan in one line, then work without stopping for questions; take the safest default and record it in HANDOFF. This session CHANGES CODE. Do not redo what is written; VERIFY it first.

Environment: Node 22, PostgreSQL 16 per session (`apt-get update; apt-get install -y postgresql icecast2 nginx rsync ffmpeg`, `pg_ctlcluster 16 main start`, role cr/crtest superuser), liquidsoap 2.4.5 .deb from the GitHub release v2.4.5 (SHA-256 in docs/LIQUIDSOAP.md). Long suites: `setsid nohup bash -c '...' &` plus a status file. Do not run suites at the same time as builds (routing is timing-sensitive).

## 1. Verify what is written but unrun
- `npx tsc --noEmit` and `npm run build` in both apps. `npm run test:shell` (new duck parsing checks) and `npm run test:azura-gate:browser`.
- cr: test:routing, test:routing:azuracast (the last run was cut off), test:control-port, test:emergency, test:random, test:backend, test:smoke, test:admin, test:security, test:parity and the :pg twins. Baseline before the change was exit 0 for all of those that were run (see HANDOFF).
- Browser suites in cr: csp, pages, emergency, library, redesign, manual-fixes, dropdowns (about 6 min), overflow. The new Quick announcement panel on /announcements may break an old count (panels, headings, overflow at 360): fix the NEW code, never weaken an assertion; if an old assertion is now false, replace it and list it.
- Add a browser/API test for /api/announcements/quick: permission (rj denied), forced needs confirmation and the grant, audit line quick_announcement, demo TTS accepted, 429 on rate limit, text length limits, on sqlite and postgres.
- Re-measure ducking with scripts/mount-probe.mjs on standalone Liquidsoap 2.4.5 + Icecast and record real dB (test:routing already measured 4.8 percent = -26.4 dB). Try to measure the web-listener delay (Icecast buffering) and record it.

## 2. Finish Task 6 documents
- Append to cr/MANUAL_TESTING.md (do not rewrite): steps to load cr-routing.liq into AzuraCast (Station > Edit Liquidsoap Configuration, section `pre_broadcast`, see docs/LIQUIDSOAP.md; use literals for the token/dir/port; the CR_DUCK_* variables are optional because the app sends its values with each announcement) and a manual list: send an announcement, listen on http://localhost:8000/radio.mp3 (or the station's stream URL) and on the website mini player, music dips to about 5 percent and returns smoothly, PA only / web only / both. End with NOT VERIFIED.
- Append a "Local-run notes" item (PowerShell has no `&&`/`sed`, use `npm.cmd`; NEXT_PUBLIC_AZURACAST_BASE_URL is only the origin; stream URL in NEXT_PUBLIC_RADIO_STREAM_URL; NEXT_PUBLIC_* are baked at build, rebuild after editing; cr/.env.local AZURACAST_BASE_URL / AZURACAST_STATION_ID). End with NOT VERIFIED.
- Update docs/LIQUIDSOAP.md and docs/OPERATOR_GUIDE.md (append only) for the 5 percent ducking and the Quick announcement; the banner table there still mentions the removed SIMULATED chip: add a note, do not rewrite.

## 3. Task 5: footer (college-radio), look at it
Start the built site, open at 360, 768, 1366, 1920: spacing, empty bands, wrapping, overflow, links, contact items only when set, no raw URL as address, keyboard focus, contrast, mini player overlap rule (part 14 C2). Fix what is wrong, then list what remains. Extend test:site / test:redesign: footer links return 200, no overflow at 360, college facts present when env set and absent when set empty. Check the About page "About the college" section the same way, and run the college-radio matrix: test, test:validation, test:config, test:ratelimit, test:cache, test:http, test:hostile, test:site, test:redesign (default TZ and TZ=Asia/Kolkata). Re-read the three official pages (https://ilead.net.in/, /about, /contact-us/) and compare every shown fact with them by eye.

## 4. Finish
Rerun everything touched (lint/typecheck, both builds, all suites above, :pg twins). One zip (no node_modules, .next*, data, .env, logs, tsbuildinfo) via `zip -rD`, SHA-256 and file counts before/after, new HANDOFF block on top, new NEXT_SESSION_PROMPT.md, report per task with exit codes and NOT VERIFIED (real PA, Piper, real AzuraCast control of announcements and the 5 percent ducking on the owner's AzuraCast, real AzuraCast HLS, any CDN, 15,000 listeners, macOS, the college facts beyond the fetched pages; A3, Windows, other browsers, phones and Node 26 are OWNER-REPORTED as verified).

## Open owner questions (ask in the final report, do not change unasked)
1. Speak live through a microphone (BUTT/Mixxx) from the Control Room? (Live-RJ path already ducks; not built.)
2. Should /emergency be excluded from the "AzuraCast not connected" layer?
3. Station YouTube/Instagram addresses (the old YouTube link was a bare youtube.com and was removed).
4. Full official college name wording and whether AICTE/UGC approvals should be shown (not confirmed on the fetched pages).

Rules (unchanged): strict CSP, no inline scripts, permission checks and audit-log writes on admin routes, migrations 001-012 and sqlite/postgres parity, keep route and env names, never weaken or delete an assertion, do not edit cr/docs/FIRST_DEPLOY_RUNBOOK.md, do NOT touch A3, do not delete/merge/rewrite any guide. Every document you change ends with "NOT VERIFIED".

NOT VERIFIED
