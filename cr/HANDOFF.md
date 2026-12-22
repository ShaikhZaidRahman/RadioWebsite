# Part 16, second block (21 Dec 2026): microphone access per RJ, Docker, college YouTube removed, harbor test

## Done (owner answers)
- College YouTube link removed from the About page (and NEXT_PUBLIC_COLLEGE_YOUTUBE_URL).
- Microphone: administrators always; an RJ only when an operator or administrator ticks them (Go live > "Who may use the microphone"); operators cannot use it. New permission live:grant, route /api/live/access, migration 013 (users.can_mic, both dialects). Removing access ends a running session. Toggle, uses the current device's microphone. This replaces the earlier "operator and admin" default.
- Docker: ffmpeg in the image, LIVE_SOURCE_* and LIVE_MIC_* passed through compose, new cr/.env.docker.example.
- New npm run test:live-mic:harbor (Liquidsoap 2.4.5 input.harbor, generated tone): 5/5.

## Results
All cr and college-radio suites exited 0 in this round, except test:live-mic:browser (checkbox did not show the tick: fixed, then 40/40) and test:csp:pg (leftover users in the test database: recreated, then 32 passed). Only those two were re-run after the checkbox fix.

## Not verified
Docker build and run, a real microphone, a phone, a real AzuraCast, real PA.

NOT VERIFIED

# Part 16 (21 Dec 2026): STOPPED at the owner's request to package. Microphone fixed; station YouTube removed; college-radio browser suites NOT CONFIRMED.

## Done
- Microphone: the page stopped the recorder on the status fetched before the start. LiveMic.tsx now acts on "off" only after a status showed this session on; an upload's 409 shows the "switched off by the server" message and sends no stop.
- Test fix: the foreign-Origin request now sends the session cookie (403 expectation unchanged). micConfig() unit checks added to scripts/live-test.ts.
- Station YouTube removed (Footer.tsx, config.ts; NEXT_PUBLIC_STATION_YOUTUBE_URL now has no effect). No existing assertion expected it, so none was replaced; college-footer.e2e.mjs has a new "no YouTube link" check.
- Docs: desk microphone added to cr/README.md, cr/docs/DEPLOY.md, cr/docs/OPERATOR_GUIDE.md, MANUAL_TESTING.md.
- Recorded default: live:mic stays with operator and admin.

## Results
cr, all exit 0: tsc, build, live 32, live-mic:browser 34, quick 62, quick:pg 62, quick:browser 39, shell 16, security 71, admin 22, smoke 20, csp 32, csp:pg 32, azura-gate 35, pages 48, emergency 38, dropdowns 219, overflow 1410, redesign 97, library 103.
college-radio: tsc 0, build 0, test:config 28/0. test:college ran but its result was not read. test:redesign was interrupted by a command time limit and may be incomplete. test:site was not run.

## Found, not changed
- The Docker image has no ffmpeg and docker-compose.yml does not pass LIVE_SOURCE_*: the button does not work under Docker as shipped.
- AzuraCast's streamer port is Liquidsoap harbor; the test used Icecast.
- A stop sent while a start is still connecting is ignored.
- A demo show in college-radio/src/lib/data.ts has a placeholder youtube.com link.

NOT VERIFIED

# Part 15, SIXTH pass, LATER STOP (21 Dec 2026): STOPPED at the owner's request in the middle of the desk-microphone work. It is WRITTEN, BUILT, and its test FAILS. The YouTube removal is NOT DONE.

## Owner answers this turn
- "Yes, a microphone button would be good" -> started: a Go live > "Speak from this computer" button (browser microphone -> Control Room server -> ffmpeg -> raw Icecast PUT source connection to the AzuraCast streamer port).
- "No station YouTube address, remove the YouTube logo and link" -> NOT DONE. To do: remove the YouTube SocialLink from college-radio/src/components/Footer.tsx (and the `youtube` entry of `social` in college-radio/src/lib/config.ts, plus any test or doc that expects it, e.g. college-footer.e2e.mjs, redesign.e2e.mjs, config tests; replace, do not weaken, and list them). The COLLEGE's own YouTube on the About page (COLLEGE_DEFAULTS.youtube, @ileadkol) is a different thing; the owner said "station", so it was left alone: ASK if it should go too.

## Microphone: what exists (all NEW, none of it passed a test yet)
- cr/src/lib/liveMic.ts (server: one session at a time in memory of this process, ffmpeg encodes webm/opus to MP3 128k, node opens the Icecast PUT socket itself so the password is not on a command line; idle stop after LIVE_MIC_IDLE_SEC (10), limit LIVE_MIC_MAX_MINUTES (240); every end is logged as live_mic_stop), routes cr/src/app/api/live/{start,chunk,stop,status}/route.ts, cr/src/components/LiveMic.tsx (confirm dialog, level meter, in-order 250 ms uploads), LiveView/page wired, new permission `live:mic` (operator and admin; RJ none; the RJ page shows a plain "cannot use" text).
- New env (README/OPERATOR_GUIDE NOT yet updated for these): LIVE_SOURCE_USER, LIVE_SOURCE_PASSWORD (secret, server only), LIVE_SOURCE_TLS, LIVE_MIC_IDLE_SEC, LIVE_MIC_MAX_MINUTES, plus the existing LIVE_SOURCE_HOST/PORT/MOUNT. The microphone button is off ("not set up") until host, port, user and password are all set. ffmpeg must be installed on the Control Room machine. The browser needs https (or localhost).
- Test: cr/scripts/live-mic-browser.mjs (`npm run test:live-mic:browser`; real Icecast + real ffmpeg + Chromium with a fake microphone). Last result: 10/12 before it stopped, then crashed.
  1. FAIL "a signed-in operator's request with a foreign Origin is refused (403)": got 401. Probably the test (ctx.request may not carry the session cookie, or proxy.ts answers first), not the route. Check how quick-announcement-test.ts does it (it passes with a cookie header).
  2. REAL PROBLEM: after "Start, ON AIR" the page shows "The microphone was switched off by the server" and ON AIR never appears. Something ends the session right after start. First step: read the live_mic_stop log line (the test now prints it) to see which of the three failure reasons fired ("audio encoder stopped: ...", "connection to the streamer port was lost", or ffmpeg start). Suspects: (a) the sourceConnect handshake: I remove the socket "close" listener but the Icecast answer may not be "100/200" and the data handler consumes the first bytes; Icecast may reply to `Expect: 100-continue` only after a delay, or close the socket; (b) ffmpeg fails reading webm from a pipe (the first chunk of a MediaRecorder stream is needed; probesize 32768 may be too small); (c) status polling: LiveMic.tsx stops the recorder when /api/live/status says active=false, which can race with the start (status poll every 3 s may return a stale active=false just after start: add a grace period or ignore stale answers). (c) is the most likely given the page text; check it first.
- Not touched yet: the unit checks of micConfig() (add to scripts/live-test.ts), docs (OPERATOR_GUIDE, MANUAL_TESTING, README env table), LIQUIDSOAP docs. The earlier statement in OPERATOR_GUIDE "The Control Room has no microphone button" is now OUT OF DATE.
- The cr build (npm run build) succeeded with these files; tsc exit 0. Nothing else was re-run after the microphone code was added: the suites listed below in the earlier block ran BEFORE it. The new `live:mic` permission and the new routes may affect test:security, test:admin, users tests, overflow/csp page lists: re-run them.
- Processes: the last test run was aborted; if a session is reused, stop stray icecast2/next processes (do not `pkill -f` with a pattern in your own command line).

NOT VERIFIED (the microphone button has never worked end to end)

# Part 15, SIXTH pass (21 Dec 2026): owner answers applied. Go live page (microphone via BUTT/Mixxx), /emergency excluded from the AzuraCast gate. College site: no change needed.

## Owner answers and what was done
1. Live microphone: built as `/live` ("Go live", sidebar, permission station:view, read-only). Shows live status (station poll) and BUTT/Mixxx connection details and steps. SAFE DEFAULT, recorded: the audio goes from BUTT/Mixxx straight to AzuraCast's streamer port, NOT through the Control Room; there is NO browser microphone button (would need an audio bridge to AzuraCast/Icecast; not built, not claimed). Settings (new, optional, not secret): LIVE_SOURCE_HOST (default host of AZURACAST_BASE_URL), LIVE_SOURCE_PORT, LIVE_SOURCE_MOUNT; malformed or missing = not shown, "copy it from AzuraCast", no guessed number. The password is never stored or shown. No new migration, no write route, so no new audit line (read-only page). Files: src/lib/liveSource.ts, src/app/(app)/live/page.tsx, src/components/LiveView.tsx, Sidebar entry.
2. /emergency excluded from the gate: AppShell computes `gate = null` for /emergency and its subpaths.
3. Instagram https://www.instagram.com/ilead.onair/ was ALREADY the station default in college-radio config.ts (matches your address, no change). YouTube stays hidden (no address given).
4. Only the main phone and the college website link: already so (footer links the college website; About shows only +91 9163122222; 033-4018-2000/2 and AICTE/UGC are not shown). No change, college-radio untouched, not re-run.

## Test changes (none weakened; replaced/added listed)
- azura-gate-browser.mjs: REPLACED the assertion "A: the layer also covers /emergency" by "/live is covered" plus three new ones ("does NOT cover /emergency", "/emergency is not inert", "the layer is back on the next screen"). 32 -> 35 checks.
- redesign-browser.mjs: REPLACED the count "all 12 links" by 13 (new sidebar item). ADDED a waitFor visible before the same assertion (the drawer has a 200 ms visibility transition; one run failed on this race, three later runs passed; the cause is my reading, not proven).
- Page lists: /live added to overflow, dropdowns, csp; /emergency added to csp.
- NEW scripts/live-test.ts (npm run test:live): 18/18.

## Verified this session (real exit codes, counts read)
- cr tsc exit 0, build exit 0 (/live is in the route list). test:live 18/18. test:shell 16/16. test:azura-gate:browser 35/35. test:csp 32/32, test:csp:pg 32/32 (Postgres had stopped on its own once; restarted with pg_ctlcluster). test:pages:browser 48, emergency:browser 38, dropdowns 219/219 (/live: 0 selects), overflow 1410/1410, redesign 97/97 (final), manual-fixes, library 103, quick:browser 39/39: exit 0. test:security, test:smoke, test:admin exit 0 (counts not re-read this pass).
- Documents appended (end with NOT VERIFIED): cr/docs/OPERATOR_GUIDE.md, MANUAL_TESTING.md.

## NOT VERIFIED (new)
The Go live page was never used with a real microphone, BUTT, Mixxx or AzuraCast streamer. The statement that announcements duck a live voice comes from the engine's documented order and the earlier standalone test, not from a live-mic test. Plus everything in the fifth-pass block.

NOT VERIFIED

# Part 15, FIFTH pass (21 Dec 2026): ducking MEASURED on standalone Liquidsoap 2.4.5 + Icecast. Only a script fix; no engine or app code changed.

## Measurement (npm run measure:ducking, two runs, both exit 0)
- Script fix: `item` was "probe-1", the control port answered 400 (item must be numeric); now "9001". Row parsing and timing were fine.
- Ducked music: -50.6 dBFS vs -24.6 full = -26.0 dB = 5.0 percent. After the clip: 101 percent of full.
- Fade-down starts about 0.8 s before the clip is audible (0.5 s in run 1; 0.25 s windows). Music back within 3 dB about 1.5 s after the clip window ends, full at about 2 s.
- Web-mount delay after the control port accepted: 4.8 s in both runs. ESTIMATE (Icecast burst makes stream time lag wall time; local setup only). The Quick announcement wording therefore stays "a few seconds" (not changed).
- Appended (append only) to cr/docs/LIQUIDSOAP.md, ending with NOT VERIFIED.

## Environment
Node 22.23.5, PostgreSQL 16, icecast2, nginx, rsync, ffmpeg, Liquidsoap 2.4.5 .deb SHA-256 1e0233bf...b943 (matches docs). npm ci and build exit 0 in both apps.

## Verified this session (real exit codes, pass counts read from the output)
- tsc --noEmit: cr exit 0, college-radio exit 0. Both apps: npm run build exit 0 (before the script change; the change touched only scripts/ducking-measure.mjs, so no rebuild needed).
- cr test:quick 62/62 sqlite exit 0; test:quick:pg 62/62 postgres exit 0; test:quick:browser 39/39 exit 0 (the previous note said 38; this is the actual count of this run). college-radio test:college 80/80 exit 0.
- Optional :pg twins (package names are test:*:pg): worker 24 checks, crossproc 16, website 98, health 8, dbcheck 55/0 failed, backup 60/0 failed, images 23: all exit 0. fuzz:pg exit 0 ("FUZZ OK: 0 responses of 500 or more"). piper:pg exit 2 = SKIPPED, not passed (needs PIPER_BIN and PIPER_MODEL_DIR; no Piper here).
- Everything else passed in the fourth pass and was not touched.

## NOT VERIFIED
Real PA, Piper, real AzuraCast control of announcements and the 5 percent ducking on the owner's AzuraCast, real AzuraCast HLS, any CDN, 15,000 listeners, macOS, college facts beyond the fetched pages. OWNER-REPORTED as verified: A3, Windows, other browsers, phones, Node 26. The 4.8 s web delay is an estimate.

NOT VERIFIED

# Part 15, FOURTH pass (21 Dec 2026): STOPPED at the owner's request. Quick announcement and footer verified; ducking re-measure script WRITTEN NOT RUN.

## Verified this session (real exit codes)
- Both apps: tsc and build exit 0 (cr rebuilt after the RJ fix; college-radio rebuilt after the config and schedule fixes). cr test:shell 16/16, test:azura-gate:browser 32/32.
- cr sqlite: test:routing, :azuracast, control-port (65), emergency (100), random (54), backend (18), smoke (20), admin (22), security (71), parity (12 migrations): all exit 0.
- cr :pg: smoke, backend, random, admin, security, emergency, library (131/131 on sqlite AND postgres), csp:pg (30/30; needs `CREATE DATABASE crcsp`).
- NEW test:quick and test:quick:pg: 62/62 on both. NEW test:quick:browser: 38/38.
- cr browser suites on the final build: csp, pages, emergency (38), library, redesign, manual-fixes, dropdowns, azura-gate, overflow (1302/1302): all exit 0.
- college-radio default TZ: test, validation (38), config (28), ratelimit, cache, http (48), hostile (69), site, redesign, schedule, NEW test:college (80/80): all exit 0.
- college-radio TZ=Asia/Kolkata (from the status file): test:schedule exit 0, test:redesign exit 0, test:site exit 0, test:validation exit 0, test:config exit 0, test:ratelimit exit 0, test:cache exit 0, test:http exit 0, test:hostile exit 0, test exit 0.

## Code changes this session
- cr: QuickAnnouncement split: users without announcement:trigger get a read-only panel and make NO request (before: RJ polled /api/announcements/quick, got 403, console error). PrioritySelector got `showHelp` (default true); the Quick panel hides the old "does not interrupt a live broadcast" line, which contradicted its own forced wording.
- college-radio: ProgrammeSchedule opens on the STATION's weekday (was the browser's; ON AIR never showed when the two differ). config.ts college summary aligned to the official About wording (removed "film, science, short professional courses"); comments corrected.

## Test changes (none weakened; replaced assertions listed)
- library-browser.mjs: the PA ONLY radio locator is scoped to `section[aria-label="Trigger announcement"]` (the Quick panel has the same radios). Same assertion.
- overflow-browser.mjs: the dropdown-cover check scrolls the select into view first (Quick panel moved it below the fold). Same assertion.
- NEW: scripts/quick-announcement-test.ts, quick-announcement-browser.mjs (runs with scripts/azura-stub.mjs because the "not connected" layer makes the page inert), college-footer.e2e.mjs (two builds, default env vs every NEXT_PUBLIC_COLLEGE_* empty), a footer block and a Los Angeles/Kolkata weekday check in redesign.e2e.mjs. A POST with no Origin header is accepted by design (guard.sameOrigin); the test says so.
- package.json scripts added: cr test:quick, test:quick:pg, test:quick:browser, measure:ducking; college-radio test:college.

## Documents appended (all end with NOT VERIFIED)
MANUAL_TESTING.md (at the zip ROOT, not cr/): AzuraCast load steps + listening list + Local-run notes. cr/docs/LIQUIDSOAP.md and cr/docs/OPERATOR_GUIDE.md: 5 percent ducking, Quick announcement, banner note (Header.tsx has no SIMULATED chip any more; checked in code).

## Official pages (re-read 21 Dec 2026, mostly through search text plus a full fetch of the About page)
Email contact@ilead.net.in, phone +91 9163122222 (admissions), MAKAUT, 2010, address, full name (spelled out in the About text): match the site. NEW: the contact page labels 033-4018-2000/2 "for other queries" (not added to the site; owner decision). AICTE appears only on a third-party site: still not shown. /contact-us/ itself could not be fetched directly.

## NOT DONE
- scripts/ducking-measure.mjs (npm run measure:ducking) is written and syntax-checked, NEVER RUN: it is the mount-probe re-measure of the real dB and an estimate of the web-listener delay. Only test:routing's 4.8 percent (-26.4 dB) exists.
- :pg twins of worker, crossproc, website, health, fuzz, dbcheck, backup, images, piper (not touched by this work).
- Rereads of any exit code not listed above.

NOT VERIFIED

# Part 15, THIRD attempt (21 Dec 2026): STOPPED EARLY at the owner's request. Second attempt's code verified on a first batch; two new tests WRITTEN but NOT RUN; documents and footer tasks NOT DONE.

## Environment set up this session
Node 22.24, PostgreSQL 16 (role cr/crtest), icecast2, nginx, rsync, ffmpeg, Liquidsoap 2.4.5 .deb: SHA-256 1e0233bf152baffdaa0fb61d8c86d4879cab440d5310711242897b9bc739b943 (matches docs/LIQUIDSOAP.md). npm ci in both apps exit 0.

## Verified this session (real exit codes, sqlite only)
- `npx tsc --noEmit`: cr exit 0, college-radio exit 0.
- `npm run build`: cr exit 0, college-radio exit 0.
- cr `test:shell` exit 0, 16/16 (the duck parsing checks). `test:azura-gate:browser` exit 0, 32/32.
- One sequential batch (status file) with the 5 percent ducking in place, all exit 0: test:routing (81 s), test:routing:azuracast (81 s, the run that was cut off before now completed), test:control-port (30 s), test:emergency (43 s), test:random (1 s), test:backend (1 s), test:smoke (1 s), test:admin (7 s), test:security (6 s), test:parity (0 s).
- CAUTION: the durations of random, backend, smoke, admin, security and parity are very short. Exit codes are real but I did NOT read their output this session. Re-run them and read the pass counts before trusting them.

## Written, NOT RUN, NOT debugged (expect small fixes)
- cr/scripts/quick-announcement-test.ts (`npm run test:quick`, `test:quick:pg`): /api/announcements/quick over HTTP on a real `next start`: signed-out 401, rj 403, missing/foreign Origin refused, GET describes demo TTS and duck defaults, normal send 201 + clip (source tts, valid today, WAV) + audit line quick_announcement, forced: operator without grant 403 (audited denied), admin unconfirmed 400, confirmed 201, granted operator 201, text 3..500 limits and other validation, 429 after 6 sends per minute per user.
- cr/scripts/quick-announcement-browser.mjs (`npm run test:quick:browser`): the panel on /announcements for admin, operator without grant and rj; confirmation dialog; 360 px overflow; CSP. The priority radio selectors are guesses: fix the TEST if they do not match the markup, never weaken an assertion.
- package.json: three scripts added (test:quick, test:quick:pg, test:quick:browser). No app code was changed this session.

## NOT DONE
:pg twins; browser suites csp, pages, emergency, library, redesign, manual-fixes, dropdowns, overflow (the new panel may break an old count); mount-probe dB re-measurement and web-listener delay; Task 2 documents (MANUAL_TESTING append, Local-run notes, LIQUIDSOAP.md, OPERATOR_GUIDE.md); Task 3 footer look at 360/768/1366/1920, footer tests, About section check, the college-radio test matrix (only tsc and build ran), re-reading the three official pages.

NOT VERIFIED

# Part 15, SECOND attempt (21 Dec 2026): STOPPED EARLY at the owner's request. Task 6 engine + app code written and measured on Liquidsoap; Task 4/5 code written but NOT built, NOT browser-tested; most reruns NOT done.

## Baseline (Task 0, BEFORE any change; real exit codes)
npm ci + build of both apps exit 0. Liquidsoap 2.4.5 .deb SHA-256 1e0233bf...b943 matches docs/LIQUIDSOAP.md. Exit 0 before changes: test:routing, test:routing:azuracast, test:control-port, test:emergency, test:random, test:backend, test:smoke, test:admin.

## Task 6: announcement ducking (code written; partly verified)
- cr/liquidsoap/cr-routing.liq: smooth_add replaced by a gain ramp per output (step every 0.05 s, linear). Target = lowered while a NORMAL item for that output is queued/playing; forced is untouched. A normal clip is held back by the fade-down time so the music is already low when it starts. Defaults 5 percent, 1 s down, 2 s up; env CR_DUCK_LEVEL_PERCENT (1..50), CR_DUCK_FADE_DOWN_SEC (0.2..10), CR_DUCK_FADE_UP_SEC (0.2..15); out-of-range ignored. `liquidsoap --check` passes.
- App: src/lib/duck.ts (parsing, same ranges, falls back to defaults), config.duck, announcement.ts sends duck/down/up with every /announce (engine ignores invalid values), src/lib/forceGate.ts (the forced-send checks moved out of /api/queue unchanged in wording and order; used by both routes), new POST/GET /api/announcements/quick (permission announcement:trigger, rate limit, TTS -> library clip valid today only -> queue item; audited as quick_announcement with who/text/destination), new component QuickAnnouncement on the Announcements page (text box, destination, optional priority with confirmation, honest notes: demo tone is not speech, Piper NOT VERIFIED, web listeners hear it a few seconds late, "not connected" wording).
- MEASURED (standalone Liquidsoap 2.4.5 + Icecast, test:routing, exit 0, 28 ok after my test fix): ducked music 4.8 percent = -26.4 dB (was about -14 dB at 20 percent). Curve in 0.25 s windows: fall starts about 1 s before the clip, fade not a jump, rise over about 2 s, back to 100 percent. Web-listener delay was NOT measured.
- Replaced assertion (listed openly): scripts/routing.ts "normal ducks live on web only" had `live > 0.008`; at 5 percent the music tone is 0.006, so that bound can no longer hold. The check keeps on(normal), live < normal/2, off(pa.normal); "still audible" is now a separate check (> 0.002) and a new check measures the ratio (3.5..7 percent). New curve checks added. Nothing deleted.
- Added unit checks for setting parsing to scripts/shell-test.mts: WRITTEN, NOT RUN.
- test:routing:azuracast after the change: was running, passed up to "forced replaces everything" when stopped; final result UNKNOWN. test:control-port, test:emergency, test:random, announcement suites on sqlite/postgres after the change: NOT RUN.
- Not done: MANUAL_TESTING item for loading cr-routing.liq into the real AzuraCast (a short pointer item was added, the full steps are in the next prompt), docs/LIQUIDSOAP.md update (a short section was appended), mount-probe re-measurement (routing.ts measurement used instead), :pg runs, browser test of the new panel (existing suites that count panels on /announcements may need updating, NOT CHECKED).
- OPEN QUESTION (not built): speaking live through a microphone (BUTT/Mixxx). The live-RJ path already ducks. Also still open: should /emergency be excluded from the AzuraCast-not-connected layer.

## Task 4: college facts (code written, NOT built or rendered)
Fetched pages: https://ilead.net.in/ , https://ilead.net.in/about , https://ilead.net.in/contact-us/ . Used: address, phone +91 9163122222 (admissions), email contact@ilead.net.in, affiliation MAKAUT, founded 2010 (About page), website, Instagram/Facebook/YouTube/LinkedIn links from the home page, summary in my words. Full name "Institute of Leadership, Entrepreneurship and Development" appears on the official site only in link names (LinkedIn slug, NIRF file names), and in the owner's prompt: marked in config.ts. LEFT OUT: AICTE/UGC approvals (home-page text and About page did not agree), the second phone "03340182000/2" (unclear), WhatsApp. No logo or photos. DEVIATION from the prompt: defaults are the verified official values (not empty); a variable set but empty hides the item, so "empty shows nothing" still holds. New env names NEXT_PUBLIC_COLLEGE_* (FULL_NAME, WEBSITE, ESTABLISHED, AFFILIATION, PHONE, EMAIL, SUMMARY, INSTAGRAM_URL, FACEBOOK_URL, YOUTUBE_URL, LINKEDIN_URL) and NEXT_PUBLIC_STATION_INSTAGRAM_URL / _YOUTUBE_URL. Address guard: a value starting with http(s):// is never shown as an address (default used, reported in `placeholders`). test:config extended: 28 passed, 0 failed (the only college-radio test run). The facts are as of 21 Dec 2026 and only as fetched; the fetch tool summarises pages, so re-check by eye.

## Task 5: footer (code written, NOT checked in a browser)
Footer.tsx rewritten: compact grid, "The student-run radio of <college>" linking to the official site, address as text, e-mail, every page link, aria-current, station social links, year line. The bare youtube.com link was removed (it was not the station's channel) unless NEXT_PUBLIC_STATION_YOUTUBE_URL is set. About page got an "About the college" section. NOT DONE: looking at 360/768/1366/1920, footer tests in test:site / test:redesign, link checks, the whole college-radio matrix, any build of the changed site.

## Not run this attempt
Both builds after my edits (only `tsc --noEmit` exit 0 in both apps after the last edits), every browser suite, :pg twins, test:azura-gate:browser, test:shell, college-radio test:* except test:config, piper, ops suites.

NOT VERIFIED

# Part 15, first attempt (21 Dec 2026): Tasks 1, 2 and 3 IMPLEMENTED and tested on sqlite (Chromium, local stub AzuraCast). Tasks 4, 5, 6 (announcement ducking to 5 percent, college facts, website footer) and the MANUAL_TESTING.md items are NOT STARTED: they are in NEXT_SESSION_PROMPT.md.

## Plan and defaults taken (nobody was asked beyond "go ahead", then "complete task 1, give me the zip and the next prompt")
Stage 1 of the owner's list: Task 1 (remove the text), Task 2 (Control Room footer), Task 3 (AzuraCast not connected layer). The owner then asked to stop and receive the zip, so stage 2 is left for the next session.

## Task 1: "ANNOUNCEMENTS SIMULATED" removed (behaviour unchanged)
- Removed: the header chip (Header.tsx), the SIMULATED badges (AnnouncementPanel, RandomView), "(simulated)" in the dashboard Broadcasting status card.
- Neutral wording kept where a user must not believe something went on air: Emergency page note is now "Not connected to the broadcast system: nothing is sent to any engine and nothing is broadcast." (safety sentence kept on purpose). Same neutral sentence in AnnouncementPanel, RandomView, SchedulePanel, MonitoringView, and the queue toast.
- NOT changed (default "keep API reasons and audit wording"): ANNOUNCEMENT_BACKEND=simulated still means nothing is broadcast; API fields `simulated`, queue/log `mode`, audit-log wording, and the per-row "simulated" badge in the announcement queue and "(simulated)" in the Emergency events list (history rows, an existing test asserts the latter).
- Replaced assertions (none deleted, none weakened; file:line = line in this zip):
  1. cr/scripts/emergency-browser.mjs:66 was `/SIMULATED: nothing is sent/` (old line 64). Now checks the new sentence "Not connected to the broadcast system: nothing is sent to any engine and nothing is broadcast" is visible, and the next line (67) checks the word SIMULATED is ABSENT from the page.
  2. cr/scripts/library-browser.mjs:180 was the toast regex `(simulated: nothing is broadcast)` (old line 178). Now `(not connected to the broadcast system: nothing is broadcast)`.
  3. New in overflow-browser.mjs (checkFooter): the header text must not contain SIMULATED, on every page, for admin, operator and rj.

## Task 2: Control Room footer
- New components/Footer.tsx, rendered at the bottom of <main> in AppShell (mt-auto, so short pages keep it at the bottom; long pages scroll to it). Content: station (BRAND.station), "Control Room v<package.json version>", current year, "Public website" link only if new env PUBLIC_WEBSITE_URL is a valid http(s) URL without credentials (default empty: nothing invented), "Staff only". Link has target=_blank and rel="noopener noreferrer". No scripts, no dependency, theme tokens so light/dark follow the app. Not shown on /login (outside the (app) layout, which has no footer).
- Layout change: (app)/layout.tsx now passes footer info to AppShell; AppShell splits into AppShell + ShellBody so the gate hook can read the station poll.
- Checks added to overflow-browser.mjs (existing suite): footer present exactly once, text, website link + rel, inside the window, at the bottom (gap <= 30 px), compact (<= 90 px high), for admin at 360/768/1024/1366/1440/1920 and for operator and rj at 360/1366/1920, on all 12 pages. Result 1302/1302.

## Task 3: "AzuraCast is not connected" layer
- Source of truth: the existing 5 s station poll (StationProvider/usePoll). No second poller. `st.mode === "demo"` = not connected. /api/station now also returns `azuraOrigin` (origin only, no credentials/path) and the reason passes through `safeReason()` (strips credentials in URLs and the API key). New config helpers: azuraOrigin, publicWebsiteUrl, safeReason (scripts/shell-test.mts, 9 checks).
- Messages: (a) not configured: "AzuraCast is not connected. Set AZURACAST_BASE_URL and AZURACAST_STATION_ID in cr/.env.local and restart." (b) configured but down: "AzuraCast is not reachable at <origin>. Check that it is running." plus the short reason (for example "HTTP 503").
- Behaviour: fixed full-screen dim layer (z-60) + centred dialog (role=dialog, aria-modal, labelled by its heading, described by its text). Everything behind is `inert` (not clickable, not focusable). Focus moves into the dialog on show, Tab is kept on its only control, no Escape and no close button, focus is restored to the element that had it when the layer goes away. It unmounts by itself on the next successful poll, no reload (measured 5.4 s after the stub came up with a 5 s poll).
- Debounce (the app had none, so recorded): nothing before the first status answer; "not configured" shows at once; if the first answer is already "not connected" it shows at once; once the station has been connected in that tab, 2 failed polls in a row are needed (GATE_FAILED_POLLS = 2). A new `fetchedAt` counts as one more answer.
- Placeholder content: while not connected, NowPlayingCard, StationStatusCard (badge "NOT CONNECTED") and BroadcastStatusCard show neutral "Not connected" text; no demo track, playlist, listener count or station name is rendered.
- Safety default (as in the prompt): the layer covers every signed-in page, including /emergency, and the only control is Sign out. OPEN QUESTION FOR THE OWNER (recorded, not decided): while AzuraCast is down the Emergency page is covered and an emergency cannot be started from it, although the emergency path goes through Liquidsoap, not AzuraCast. If the owner wants the Emergency page excluded, it is a one-line path check in AzuraGate/AppShell.
- Test harness: new scripts/azura-stub.mjs (tiny AzuraCast: stop/start on the same port, setMode("error") for HTTP 503). csp-browser, emergency-browser, library-browser, pages-browser, redesign-browser and overflow-browser now start the stub and set AZURACAST_BASE_URL/AZURACAST_STATION_ID so every old assertion still runs unchanged. dropdowns and manual-fixes already had a fake AzuraCast.
- New suite: `npm run test:azura-gate:browser` (scripts/azura-gate-browser.mjs), 32/32: text (a) and (b), role/aria-modal/label, focus in and kept, Escape ignored, only Sign out, background inert and not clickable, no demo text on the dashboard, covers /announcements /library /emergency, no sideways scroll and fits at 360 px, Sign out works, API key never in the page or /api/station, HTTP 503 reason, disappears within one poll without reload, one failed poll shows nothing and the second shows the layer, focus restored, no CSP violations or page errors.

## Results (exit codes; sqlite unless :pg)
```
cr typecheck 0 | npm run build 0
test:shell 0 (9) | test:smoke 0 | test:backend 0 (18) | test:admin 0 (22) | test:security 0 (71)
test:parity 0 (12 migrations) | test:smoke:pg 0 | test:backend:pg 0 | test:admin:pg 0 | test:security:pg 0
test:csp 0 | test:emergency:browser 0 | test:pages:browser 0 | test:manual-fixes:browser 0
test:library:browser 0 | test:redesign:browser 0 | test:overflow:browser 0 (1302/1302)
test:azura-gate:browser 0 (32/32)
test:dropdowns:browser 0 (373 s, 215 PASS, 0 FAIL; run detached with setsid because it is longer than one tool call)
```
Environment: Node 22.24, PostgreSQL 16 installed from apt this session (role cr/crtest). No liquidsoap, icecast2, nginx or rsync here, so test:routing, test:emergency (part B), test:control-port, test:random, test:piper and the ops suites were NOT run (nothing in them was touched). Browser suites were not run in :pg mode (test:csp:pg etc.) and test:emergency/test:library/test:e2e :pg were not run: the changes do not touch storage, no migration.
College-radio: not touched, not rerun.

## NOT VERIFIED
Real AzuraCast (the layer was tested with a stub), phones, Windows, other browsers, Safari (`inert` support), the owner's .env.local, real PA, Piper. The Emergency-page coverage decision. The :pg browser suites and the routing/control-port/random suites (no tools here). Tasks 4, 5, 6 do not exist yet.

---

# Part 15 request (21 Dec 2026): OWNER REQUEST RECORDED, NO CODE CHANGED. This block and NEXT_SESSION_PROMPT.md are the only changes; the next session implements the list.

## What the owner asked for (verbatim in substance)
Control Room: (1) remove the text "ANNOUNCEMENT SIMULATED"; (2) add a footer; (3) when AzuraCast is not connected, say so instead of showing template/moving-song content: dim the area, show a modal over the dashboard and other screens saying AzuraCast is not connected, and the modal disappears as soon as the connection is made.
College radio website: (4) add details about the college from the college's official website; (5) fix the footer; (6) added later the same day: announcements work like this: click the button in the Control Room, say what the announcement is, the website listeners and the PA hear it while the music is turned down to 5 percent with an automatic fade down and fade up (now Task 6 in the prompt; today's routing ducks to 20 percent with 0.5 s smoothing).

Owner-reported (21 Dec 2026, not tested by me): A3 verified, Windows and other browsers tested, phone view tested, Node 26 verified. Still open: the real PA and Piper.

## Decisions taken without asking (safest defaults, written into NEXT_SESSION_PROMPT.md)
- "Implement" was read as: write the prompt for the next session and deliver the zip; no application code was changed in this turn.
- The college is taken to be iLEAD, Kolkata (the owner's .env.local has NEXT_PUBLIC_COLLEGE_NAME=iLEAD); a web search found https://ilead.net.in/ as the likely official site. Not yet fetched or verified.
- "Fix the footer" had no detail, so the prompt lists a default checklist and asks the next session to record open questions.
- The modal covers every signed-in page except /login and keeps Sign out reachable; whether the Emergency page should be covered is the owner's call (recorded as open).
- Removing the "simulated" text will make some existing assertions false; the prompt requires each to be REPLACED and listed openly, never deleted or weakened.

## Owner's local setup (for context; from the chat, not verified here)
Windows + WSL + Docker Desktop, AzuraCast at http://localhost (station `college_radio`, stream on port 8000 /radio.mp3). First local-run mistakes found: `NEXT_PUBLIC_AZURACAST_BASE_URL` was set to the public-page URL (must be the origin only), `NEXT_PUBLIC_RADIO_STREAM_URL` was missing (site said it cannot reach the stream), `NEXT_PUBLIC_STATION_ADDRESS` held a URL. Not a code defect; noted for MANUAL_TESTING.md in the next session.

## Zip
Files before 378, after 378 (HANDOFF.md and NEXT_SESSION_PROMPT.md changed). A3 untouched. FIRST_DEPLOY_RUNBOOK.md untouched. The previous ninth-attempt block (below) stands.

## NOT VERIFIED
Everything in the request list: none of it is implemented or tested. The college facts. The owner's AzuraCast setup. Real PA, Piper, real AzuraCast control and the 5 percent ducking, macOS. A3, Windows, Edge, Firefox, WebKit, phones and Node 26 are owner-reported as verified; I did not test them.

---

# Part 14, ninth attempt (19 Dec 2026): Tasks 1, 2 and 3 FINISHED. Every suite that was run exits 0 except three that are environment gaps (listed). The two proxy.ts workarounds are STILL NEEDED on next 16.5.3 (measured). One new file (a manual probe script); no other code, test, migration or dependency changed.

## Plan and defaults taken (nobody was asked)
Rerun on the code as received. Safest defaults: no source change; the two workarounds in college-radio/src/proxy.ts stay; the throwaway PostgreSQL role `cr`/`crtest` was created because the fresh cluster had none; suites needing tools that are not installed here are reported as skipped, not passed.

(The follow-up section below supersedes the three environment gaps: parity, emergency part B and the :pg/ops suites were run later in the same attempt; only piper stays skipped.)

## Task 1: setup, builds, suites (app script exitcode seconds; detached resumable runner with status file, no "/" in log names)
```
cr npm ci 0, college-radio npm ci 0
cr build 0 12s
college-radio lint 0 3s
college-radio build 0 10s
college-radio test:ratelimit 0 0s
college-radio test:cache 0 14s
college-radio test:http 0 5s
college-radio test:hostile 0 19s
college-radio test:hostile:canary 0 10s
cr test:smoke 0 1s
cr test:backend 0 1s
cr test:security 0 4s
cr test:admin 0 3s
cr test:library 0 2s
cr test:images 0 1s
cr test:upgrade 0 10s
cr test:parity 1 0s  -> environment: ECONNREFUSED 127.0.0.1:5432 (PostgreSQL was down). After `pg_ctlcluster 16 main start` and creating role cr: cr test:parity 0 0s
cr test:emergency 2 3s -> 57 passed, 0 failed, part B SKIPPED (no liquidsoap, icecast2 here). Exit 2 = skipped, not passed. Baseline 0 had liquidsoap 2.4.5 and icecast.
```
- Differences from the HANDOFF baseline: none in behaviour. The only non-zero results are the three environment gaps above (parity before PostgreSQL was started, emergency part B, piper). No test was changed and no code was fixed because nothing failed.
- Only a sample of cr suites was run (as asked). The :pg suites, routing, ops-*, tls, proxy, e2e, worker, fuzz and the other baseline suites were NOT rerun (no cr change).
- Environment: Node 22.23.5, 2 CPUs, PostgreSQL 16 from apt (started by hand), no liquidsoap, icecast2, nginx or rsync.

## Task 2: cr browser suites and piper (PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright, Chromium only)
```
cr test:csp 0 18s
cr test:emergency:browser 0 6s
cr test:pages:browser 0 17s
cr test:library:browser 0 33s
cr test:redesign:browser 0 64s
cr test:manual-fixes:browser 0 19s
cr test:dropdowns:browser 0 359s
cr test:overflow:browser 0 72s
cr test:piper 2 0s -> SKIPPED (not passed): PIPER_BIN and PIPER_MODEL_DIR are not set, no voice model on this machine
```
All eight browser suites passed on Chromium (no FAIL line). test:piper is not in the baseline and did not run for real. The website browser suites were not rerun this time (the addendum block has test:site and test:redesign green on the same code).

## Task 3: are the two workarounds in college-radio/src/proxy.ts still needed on next 16.5.3? YES, both.
Method: a copy of college-radio with the two calls removed from proxy() (`badPath`, `publicFileGuard`), built (exit 0) and started with `next start`, next to the normal build; the same requests sent to both with the new `scripts/proxy-workarounds-probe.mjs` (exit 0 = both still needed, 3 = a guard is no longer needed, 1 = normal build wrong).
```
request                                   normal build   without the guards
GET /shows/%                              400            500
GET /shows/%E0%A4%A                       400            500
GET /rjs/%zz                              400            500
POST /demo/sample-episode.mp3             405            500
DELETE /demo/sample-episode.mp3           405            500
GET /demo/sample-episode.mp3 Range 999999999-   416      500
(unchanged both: GET / 200, GET file 200, Range bytes=0-9 206)
probe script exit 0: "both workarounds are still needed"
```
- Nothing was removed. The probe copy was only a scratch copy outside the zip. The probe script is a MANUAL tool (not in package.json, not in the default suites). Run it again after any Next upgrade: build a copy without the two guards, start both, `node scripts/proxy-workarounds-probe.mjs http://localhost:3100 http://localhost:3101`. Exit 3 would be the signal that a guard can go (then still remove it only together with a passing test).
- Same result as the comments in proxy.ts (written for 16.5.1): the unguarded status codes are still 500 on 16.5.3. Chromium/Node 22 only; Turbopack production build only.

## Follow-up in the same attempt ("do it"): the baseline suites not rerun above, now run (nothing changed in the code)
Setup: apt installed nginx, icecast2, rsync, pgbouncer (exit 0); Liquidsoap 2.4.5 .deb SHA-256 1e0233bf...b943 matched the value in docs/LIQUIDSOAP.md, `liquidsoap --version` 2.4.5; PostgreSQL 16 (apt cluster) started with `pg_ctlcluster 16 main start`, role cr/crtest superuser, databases cr and crcsp; the runner restarts PostgreSQL before every suite (it stops between tool calls). Real exit codes (app script exitcode seconds):
```
cr test:emergency 0 49s (part B ran, liquidsoap)   cr test:routing 0 66s   cr test:routing:azuracast 0 67s   cr test:control-port 0 32s
cr test:worker 0 7s   crossproc 0 9s   website 0 4s   health 0 2s   fuzz 0 43s   random 0 0s   proxy 0 5s   backup 0 5s
cr test:ops-monitor 0 59s   ops-watchdog 0 35s   ops-venue-backup 0 87s   ops-monitoring 0 16s   ops-scheduled-backup 0 24s
cr test:dbcheck 0 9s   tls 0 1s   e2e 0 12s
:pg  smoke 0 0s   backend 0 1s   admin 0 4s   security 0 5s   emergency 0 43s   library 0 2s   images 0 2s   upgrade 0 7s
:pg  worker 0 8s   crossproc 0 10s   website 0 3s   health 0 3s   fuzz 0 48s   random 0 0s   backup 0 10s   dbcheck 0 9s   e2e 0 12s   csp 0 18s
cr test:piper:pg 2 0s -> SKIPPED (not passed), no voice model
```
- Together with the sections above, every cr baseline-list suite named in this attempt has a real result on this code and none differs from the baseline (the baseline list itself was not re-read line by line; I compared by suite name and exit code). Exit 2 stays only for piper and piper:pg.
- Not run: the website browser suites, test:site, and test:redesign of college-radio (addendum has them green on the same code); `npm audit`; `test:loadtest` on cr (none exists here).

## Zip
Files before: 377 (the zip as received). After: 378 (+ college-radio/scripts/proxy-workarounds-probe.mjs). Edited: cr/HANDOFF.md, NEXT_SESSION_PROMPT.md. A3 untouched. cr/docs/FIRST_DEPLOY_RUNBOOK.md untouched. Excluded: node_modules, .next*, data, .env, logs, tsbuildinfo.

## NOT VERIFIED
Piper and piper:pg (no voice model, exit 2). The cr suites ran on this one machine with a local Liquidsoap, Icecast, nginx and PostgreSQL, not on a real host. The website browser suites this attempt. Whether the proxy.ts result holds on other Node versions or a non-Turbopack build. The new song-request limits behind a real proxy and the owner's meaning of the 100 (requests vs visitors) and the day (Asia/Kolkata). A3, real AzuraCast HLS, any CDN, 15,000 listeners, Windows, Edge, Firefox, WebKit, phones, real PA, Piper, macOS, Node 26.

---

# Part 14, eighth attempt, ADDENDUM (19 Dec 2026): the owner CONFIRMED the meaning of the song-request limit and changed it. Code changed (college-radio only); the website matrix was rerun on the new code and is green.

## Owner decision (replaces decision 3 of the seventh block)
"1 song per 5 minutes" = **a person filling in the form can send 1 request every 5 minutes**. Plus a daily cap: **the RJ accepts only the top 100 requests of the day.** Implemented in `college-radio/src/lib/requestGuard.ts` and `src/app/api/song-requests/route.ts`:
- `SONG_REQUESTS_PER_VISITOR` default **1** (was 3), window `SONG_REQUESTS_WINDOW_SECONDS` default 300.
- New `SONG_REQUESTS_DAILY_TOTAL` default **100** accepted requests per calendar day for the whole station; new `SONG_REQUESTS_DAY_TIMEZONE` default **Asia/Kolkata** (day changes at 00:00 there; invalid zone falls back to the default). When the cap is used up the answer is 429 with "Today's song requests are full: the RJ accepts only the top N requests of the day. Please try again tomorrow." (a per-visitor refusal keeps the old text).
- `SONG_REQUESTS_TOTAL` kept (env names unchanged) but is now OPTIONAL and unset by default (it was 1). If set, it limits the whole station per window; with no known visitor address it is the limit for all visitors together.
- Without `TRUST_PROXY=true` visitors cannot be told apart: all share ONE bucket (fail closed: 1 request per 5 minutes for the whole station). Production must set `TRUST_PROXY=true` behind a proxy that overwrites/appends `X-Forwarded-For`, or the per-visitor rule collapses into a station-wide rule.
- My interpretation choices, NOT confirmed: the 100 counts accepted REQUESTS (not distinct visitors); the day is the Asia/Kolkata calendar day; "top 100" = the first 100 accepted (first come first served, nothing ranks them). In memory: a restart resets the counters, several instances each count their own (each could accept 100/day).

## Files changed in this addendum (zip had 377 files, still 377)
college-radio/src/lib/requestGuard.ts, src/app/api/song-requests/route.ts, scripts/rate-limit.test.mjs, scripts/cache-audit.test.mjs, scripts/http.test.mjs, scripts/hostile.test.mjs, README.md, docs/SONG_REQUEST_API.md, docs/CACHE_AUDIT.md, ../MANUAL_TESTING.md (new item B1b and a closing "NOT VERIFIED"), cr/HANDOFF.md, NEXT_SESSION_PROMPT.md. No migration. cr untouched. A3 untouched. FIRST_DEPLOY_RUNBOOK.md untouched.
- Test changes, stated openly: (1) in `rate-limit.test.mjs` ONE assertion was REPLACED because the owner's decision made it false: "a different visitor is also refused while the station total is used up" became "a different visitor is accepted" (+ two checks that the same visitor is refused within 5 minutes and accepted at exactly 5 minutes). No other assertion was weakened or deleted. (2) New checks: daily cap 100 / 101st refused, `dailyFull()`, midnight rollover at 18:30 UTC, `SONG_REQUESTS_DAILY_TOTAL` and `SONG_REQUESTS_DAY_TIMEZONE` overrides and invalid values, unknown-address bucket. (3) `cache-audit`: new checks 6c (daily cap over HTTP, message text) and 6d (same visitor 429, other visitor 201, with TRUST_PROXY). (4) `http.test.mjs` and `hostile.test.mjs`: the one pinning line now also sets `SONG_REQUESTS_PER_VISITOR=3` and `SONG_REQUESTS_DAILY_TOTAL=100000` (their assertions were written for 3 per visitor and many requests); the env clear-lists got the new names.

## Results on the changed code (app script exitcode seconds; `npm run lint` 0 and `npm run build` 0 first)
```
college-radio test 0 1s
college-radio test:validation 0 0s
college-radio test:config 0 0s
college-radio test:ratelimit 0 0s
college-radio test:cache 0 16s
college-radio test:http 0 7s
college-radio test:hostile 0 23s
college-radio test:hostile:canary 0 22s
college-radio test:control-room 0 19s
college-radio test:loadtest 0 17s
college-radio test:schedule 0 19s
college-radio test:site 0 137s
college-radio test:redesign(default-TZ) 0 233s
college-radio test:redesign(TZ=Asia/Kolkata) 0 235s
```
- test:redesign 177/177 in both runs. `test:hostile:canary` still says nothing about the proxy.ts workarounds (open).
- NOT rerun after this change (not affected, no code change in cr): the 55 baseline suites of the seventh block (cr suites, :pg, routing, ops). The two college-radio suites with song-request code that ARE in that list were rerun above (http, hostile).
- Still not run: Task 3 (cr browser suites, test:piper).

## NOT VERIFIED
The new limits behind a real proxy with `TRUST_PROXY=true` and real visitors (only tested with a made-up `X-Forwarded-For` header on one machine). The 100-per-day count across a restart or several instances. The owner's meaning of the 100 (requests vs visitors) and of the day (Asia/Kolkata). The Task 3 suites. Whether the proxy.ts workarounds are needed on next 16.5.3. A3, real AzuraCast HLS, any CDN, 15,000 listeners, Windows, Edge, Firefox, WebKit, phones, real PA, Piper, macOS, Node 26.

---

# Part 14, eighth attempt (19 Dec 2026): Task 1 FINISHED. The six suites that had no result on the new code (next 16.5.3, 1-per-5-minutes limit) now all exit 0; with the seventh-attempt block the whole new-code matrix is green. No code, test, migration or dependency changed in this attempt; only this block and NEXT_SESSION_PROMPT.md are new.

## Results of this attempt (app script exitcode seconds; from the detached resumable runner)
```
college-radio test:ratelimit 0 0s        (RATE LIMIT OK)
college-radio test:cache 0 15s
college-radio test:loadtest 0 16s
college-radio test:site 0 147s
college-radio test:redesign (default TZ) 0 244s       177/177
college-radio test:redesign (TZ=Asia/Kolkata) 0 231s  177/177
college-radio test:hostile:canary 0 (rerun, read the output)
```
- Setup: `npm ci` exit 0 in both apps; `npm run build` exit 0 in both (logs checked, routes listed).
- Together with the seventh-attempt block: all 55 baseline suites 0 (listed there, run on this same code) plus the six above. Baseline differences: none. The 55 baseline suites were NOT rerun in this attempt (the list in the seventh block stands; same code, no change).
- Runner slip, not a test failure: the first Kolkata run showed "1 0s" because the label contained a "/" and the log path was invalid; the runner name sanitising was fixed and the suite was rerun (exit 0 above). The bad line was removed from the status file.
- Environment this time: Node 22.24.0, 1 CPU, no postgresql/nginx/liquidsoap/icecast installed, so NO `:pg` suite, routing or ops suite was rerun here (none was needed for Task 1).
- `test:hostile:canary` exit 0, 4 checks: canary secrets are not in the client bundle or prerendered output. It does NOT answer whether the two workarounds in college-radio/src/proxy.ts are still needed on next 16.5.3; that question is still open (a test that removes them is needed to answer it).

## Task 2
Recorded, not changed: "1 song per 5 minutes" = ONE accepted request per 5 minutes for the whole station (`SONG_REQUESTS_TOTAL=1`, `SONG_REQUESTS_WINDOW_SECONDS=300`). The alternative (1 per visitor) is decision 3 of the seventh block. Not confirmed with the owner.

## Task 3
NOT RUN (time): cr browser suites (test:csp, emergency:browser, pages:browser, library:browser, redesign:browser, manual-fixes:browser, dropdowns:browser, overflow:browser) and test:piper.

## Zip
Files before: 377 (this zip, excluding node_modules/.next). After: 377 (only existing files edited; HANDOFF.md and NEXT_SESSION_PROMPT.md changed). A3 untouched. FIRST_DEPLOY_RUNBOOK.md untouched.

## NOT VERIFIED
Task 3 suites. The `:pg`, routing and ops suites on this attempt's machine (they exist green in the seventh block only). Whether the proxy.ts workarounds are needed on next 16.5.3. The owner's meaning of "1 song per 5 minutes". A3, real AzuraCast HLS, any CDN, 15,000 listeners, Windows, Edge, Firefox, WebKit, phones, real PA, Piper, macOS, Node 26.

---

# Part 14, seventh attempt (19 Dec 2026): STOPPED BY THE OWNER. Next 16.5.3 and the new song-request limit are in the code; the matrix on this code is PARTLY run.

## Owner decisions of this attempt (all three recorded)
1. Update the app: both apps now use next 16.5.3 (`^16.5.3`, lockfiles resolve 16.5.3; cr `@next/env` `^16.5.3`). `npm ci --dry-run` exit 0 and `npm audit` 0 vulnerabilities in both. The 16.5.3 release notes list one change (`@next/mcp` public again); no known benefit for the apps, but the owner asked for the update.
2. `ProgrammeSchedule.tsx` stays on the BROWSER's weekday (decided, not an open question any more). Consequence, known: the `test:redesign` check C4 depends on the hour of day in the test browser's time zone (fails between 18:30 and 24:00 UTC without `TZ=Asia/Kolkata`).
3. Song requests: "1 song per 5 minutes". INTERPRETATION (not confirmed with the owner): ONE accepted request per 5 minutes for the WHOLE station (`SONG_REQUESTS_TOTAL` default 1). The window was fixed at 10 minutes, so a new variable `SONG_REQUESTS_WINDOW_SECONDS` (default 300) was added; `SONG_REQUESTS_PER_VISITOR` (default 3) is unchanged and cannot matter while the total is 1. If the owner meant 1 per VISITOR per 5 minutes, set `SONG_REQUESTS_PER_VISITOR=1`, `SONG_REQUESTS_TOTAL` high (needs `TRUST_PROXY=true` to tell visitors apart). Code: college-radio/src/lib/requestGuard.ts. Consequence: after one accepted request every other visitor gets 429 for 5 minutes.

## Files changed this attempt (vs the previous zip, which had 376 files)
```
Files prev/NEXT_SESSION_PROMPT.md and now/NEXT_SESSION_PROMPT.md differ
Files prev/college-radio/README.md and now/college-radio/README.md differ
Files prev/college-radio/docs/CACHE_AUDIT.md and now/college-radio/docs/CACHE_AUDIT.md differ
Files prev/college-radio/docs/SONG_REQUEST_API.md and now/college-radio/docs/SONG_REQUEST_API.md differ
Files prev/college-radio/package-lock.json and now/college-radio/package-lock.json differ
Files prev/college-radio/package.json and now/college-radio/package.json differ
Files prev/college-radio/scripts/cache-audit.test.mjs and now/college-radio/scripts/cache-audit.test.mjs differ
Files prev/college-radio/scripts/hostile.test.mjs and now/college-radio/scripts/hostile.test.mjs differ
Files prev/college-radio/scripts/http.test.mjs and now/college-radio/scripts/http.test.mjs differ
Only in now/college-radio/scripts: rate-limit.test.mjs
Files prev/college-radio/src/lib/requestGuard.ts and now/college-radio/src/lib/requestGuard.ts differ
Files prev/cr/HANDOFF.md and now/cr/HANDOFF.md differ
Files prev/cr/package-lock.json and now/cr/package-lock.json differ
Files prev/cr/package.json and now/cr/package.json differ
```
Added: college-radio/scripts/rate-limit.test.mjs (new `npm run test:ratelimit`, 17 checks; two deliberate mutations of the defaults made it fail, then restored). Added one check (6b, default accepts 1 then 429) to scripts/cache-audit.test.mjs. In scripts/http.test.mjs and scripts/hostile.test.mjs ONE line each now pins the old limits (`SONG_REQUESTS_TOTAL=60`, `SONG_REQUESTS_WINDOW_SECONDS=600`) in the server environment, because those checks assert "3 accepted per visitor" and "5 accepted by the total limit" that only make sense with the old numbers. No assertion was weakened or deleted. Docs updated (each ends with NOT VERIFIED): README.md, docs/SONG_REQUEST_API.md, docs/CACHE_AUDIT.md. No migration. A3 untouched. FIRST_DEPLOY_RUNBOOK.md untouched.

## Matrix on the new code: results that EXIST (app script exit time)
```
cr build 0 17s
college-radio build 0 7s
cr typecheck 0 3s
college-radio lint 0 2s
cr test:parity 0 1s
cr test:smoke 0 1s
cr test:backend 0 1s
cr test:worker 0 9s
cr test:crossproc 0 10s
cr test:e2e 0 14s
cr test:admin 0 7s
cr test:website 0 5s
cr test:health 0 3s
cr test:security 0 6s
cr test:fuzz 0 70s
cr test:random 0 1s
cr test:control-port 0 33s
cr test:library 0 3s
cr test:emergency 0 43s
cr test:images 0 2s
cr test:dbcheck 0 10s
cr test:backup 0 6s
cr test:smoke:pg 0 1s
cr test:backend:pg 0 1s
cr test:worker:pg 0 11s
cr test:crossproc:pg 0 10s
cr test:e2e:pg 0 15s
cr test:admin:pg 0 8s
cr test:website:pg 0 5s
cr test:health:pg 0 4s
cr test:security:pg 0 7s
cr test:fuzz:pg 0 83s
cr test:random:pg 0 2s
cr test:library:pg 0 3s
cr test:emergency:pg 0 44s
cr test:images:pg 0 2s
cr test:dbcheck:pg 0 10s
cr test:backup:pg 0 12s
cr test:upgrade 0 11s
cr test:upgrade:pg 0 12s
cr test:proxy 0 4s
cr test:tls 0 2s
cr test:routing 0 65s
cr test:routing:azuracast 0 67s
cr test:ops-monitor 0 59s
cr test:ops-watchdog 0 36s
cr test:ops-venue-backup 0 87s
cr test:ops-monitoring 0 16s
cr test:ops-scheduled-backup 0 25s
college-radio test 0 0s
college-radio test:validation 0 0s
college-radio test:config 0 0s
college-radio test:schedule 0 20s
college-radio test:http 0 6s
college-radio test:hostile 0 20s
college-radio test:hostile:canary 0 22s
college-radio test:control-room 0 17s
```
- Compared with the baseline list: 55 of the 55 baseline suites have a result on the new code, 0 differences. (`test:dbcheck:pg` and `test:backup:pg` compared with 0, the scram-auth baseline.)
- NO RESULT on the new code (stopped): none of the 55; and from the extra list: test:site, test:redesign(default-TZ), test:redesign(TZ=Asia/Kolkata), test:loadtest, test:cache, test:ratelimit.
- Before the stop the previous code (next 16.5.2, old limit) had a complete green matrix (sixth attempt block below): that result does NOT carry over to this code.
- Hour caveat: `test:redesign` must be run twice (default clock and `TZ=Asia/Kolkata`; 177/177 expected).

## NOT VERIFIED
The suites listed above as "no result". The next 16.5.3 upgrade and the new limiter under the full matrix. Whether the two workarounds in college-radio/src/proxy.ts are still needed on 16.5.3 (only counts if `test:hostile:canary` is in the results above). The owner's meaning of "1 song per 5 minutes" (see decision 3). A3, real AzuraCast HLS, any CDN, 15,000 listeners, Windows, Edge, Firefox, WebKit, phones, real PA, Piper, macOS, Node 26. cr browser suites and test:piper (not in the baseline).

---

# Part 14, sixth attempt (19 Dec 2026): Task 3 FINISHED. Full matrix run on the changed code: every baseline result is unchanged. No code, test, migration or dependency changed in this attempt; only this block and NEXT_SESSION_PROMPT.md are new.

## Honest state
- Ubuntu 24.04, Node 22.24.0 (the earlier attempts had 22.23.5), npm 10.9.9, ONE CPU. Setup: apt nginx rsync ffmpeg icecast2 postgresql-16 (exit 0); Liquidsoap 2.4.5 .deb SHA-256 1e0233bf...b943 matched, `liquidsoap --version` = 2.4.5; throwaway PostgreSQL 16 in /var/tmp/pgdata, `--auth-host=scram-sha-256 --auth-local=trust`, role cr/crtest superuser, port 5432 (a wrong password is rejected, checked with psql).
- `npm ci` exit 0 in both apps. `npm run build` exit 0 in both (cr 22s, college-radio 18s).
- File count: this zip 376 files, same as the previous zip (376): added 0, removed 0. Only cr/HANDOFF.md and NEXT_SESSION_PROMPT.md differ from the previous zip. (The SHA-256 of this zip is given in the session report, not here, because a file cannot contain the hash of the archive that holds it.)
- A3 untouched. FIRST_DEPLOY_RUNBOOK.md untouched. No assertion weakened or deleted. No guide deleted, merged or rewritten.

## Task 3: final matrix (app script exit time), all run on the changed code
- All 55 baseline results (list in the fourth-attempt block below) were run in the baseline order by one detached script. Compared by program against the baseline (with `test:dbcheck:pg` and `test:backup:pg` taken as 0, the scram-auth result recorded in the fifth attempt): 0 differences. This includes `cr test:parity` 0 (the earlier ECONNREFUSED was PostgreSQL stopped between tool calls; the runner now checks and restarts it before every :pg suite), `cr test:dbcheck:pg` 0 and `cr test:backup:pg` 0.
- Extra results:
```
college-radio test:site 0 140s            (all 90 site e2e checks passed)
college-radio test:redesign (default clock/TZ) 0 235s   (177/177; the run finished before 07:12 UTC, outside the 18:30-24:00 UTC window where C4 fails)
college-radio test:redesign (TZ=Asia/Kolkata) 0 237s    (177/177)
college-radio test:loadtest 0 19s         (LOADTEST OK)
college-radio test:cache 0 14s            (CACHE AUDIT OK)
```
- The first runner died during the Kolkata redesign run (no result was written); the three remaining suites (Kolkata redesign, test:loadtest, test:cache) were rerun by a second detached script, and those are the results above. The default-clock redesign run is from the first runner.
- The default-clock redesign result is hour dependent (see the fifth attempt block). It passed at this hour; that does NOT show the C4 cause is fixed.

## Task 2 removals under the full matrix
`showsOf`, `resetSiteContentCache`, `resetNowPlayingCache` (college-radio) and `useBusyKeys`, `EMERGENCY_STOP_PHRASE` (cr): grep -w over src, scripts and docs of both apps finds 0 references (HANDOFF history lines excluded), and the full matrix above is green without them. None was put back.

## Open decisions (safe defaults taken)
1. next 16.5.2 stays. The 16.5.3 release notes WERE read (newreleases.io mirror of the GitHub release): the only change listed is `@next/mcp` made public again and its deploy tests re-enabled, which does not affect either app. Not a clear improvement, so no switch.
2. `ProgrammeSchedule.tsx` starts on the browser's weekday, not the station's: left unchanged. OWNER DECISION still open.
3. `SONG_REQUESTS_TOTAL` default 60 per 10 min per process: left, documented in college-radio/docs/CACHE_AUDIT.md. OWNER DECISION still open.

## NOT VERIFIED
A3 (dropdown code), real AzuraCast HLS, any CDN, 15,000 listeners (the load test only ran reduced local stages), Windows, Edge, Firefox, WebKit, phones, real PA, Piper, macOS, Node 26. The default-clock redesign result at other hours of the day. The cr browser suites (test:csp, emergency:browser, pages:browser, library:browser, redesign:browser, manual-fixes:browser, dropdowns:browser, overflow:browser) are not in the baseline list and were not run. test:piper and test:piper:pg were not run. `npm audit` was not rerun in this attempt.

---

# Part 14, fifth attempt (19 Dec 2026): STOPPED BY THE OWNER during the final matrix. Tasks 0, 1a-1d and 2 are done in code; Task 3 is only PARTLY run.

## Honest state
- Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, ONE CPU. Original zip SHA-256 0b4947975bc20d890efebeb61b133233bd0af420ddb8eb8674833bb4a55e117b (373 files). This zip: 376 files (no node_modules, .next*, data, .env, logs, tsbuildinfo).
- Files added 3: college-radio/docs/CACHE_AUDIT.md, college-radio/scripts/cache-audit.test.mjs, college-radio/scripts/loadtest.test.mjs. Removed from the zip: 0. Changed 14: college-radio/docs/HLS_AND_CDN.md, college-radio/docs/LOADTEST.md, college-radio/package-lock.json, college-radio/package.json, college-radio/scripts/loadtest.mjs, college-radio/src/lib/data.ts, college-radio/src/lib/nowPlayingCache.ts, college-radio/src/lib/siteContent.ts, college-radio/src/proxy.ts, college-radio/tsconfig.json, cr/package-lock.json, cr/package.json, cr/src/lib/client.ts, cr/src/lib/emergency.ts.
- No migration, no dependency other than `next`/`@next/env`, no assertion weakened or deleted. A3 untouched. FIRST_DEPLOY_RUNBOOK.md untouched. No guide deleted, merged or rewritten.

## Task 0 baseline (unmodified code, then the extra runs), app script exit time
```
cr test:dbcheck:pg 0 11s
cr test:backup:pg 0 13s
college-radio test:site 0 158s
college-radio test:redesign 1 292s
DONE
college-radio test:redesign(rerun1) 1 284s
college-radio test:redesign(TZ=Asia/Kolkata, pristine copy) 0 269s
```
- Both `:pg` suites pass (exit 0) with PostgreSQL initdb `--auth-host=scram-sha-256 --auth-local=trust`: the cause was trust authentication.
- `college-radio test:redesign` exits 1 (176/177) on unmodified code: check "C4: 360px schedule: the ON AIR badge stays on one line". Reproduced twice. With `TZ=Asia/Kolkata` on a pristine copy it passes 177/177. Cause (checked in code): the test browser runs in the sandbox's UTC; the station time zone is Asia/Kolkata (+5:30); between 18:30 and 24:00 UTC the two dates differ, and `ProgrammeSchedule.tsx` starts on the BROWSER's day while ON AIR needs the STATION's day. So the test depends on the clock hour, and a listener in another time zone starts on the wrong day tab at those hours. NOT changed (owner's decision; the test was not touched).

## Task 1a: Next
- Both apps: next 16.5.1 -> 16.5.2 (`^16.5.2`, lockfiles resolve 16.5.2); cr `@next/env` -> `^16.5.2`. 16.5.2 is the version the 15 Dec advisory names as patched. 16.5.3 (npm latest, 17 Dec) release notes could NOT be read (GitHub API 403, fetched release page was an old copy), so 16.5.3 was not chosen.
- Workarounds in college-radio/src/proxy.ts rechecked on 16.5.2 (guards disabled vs active, own build, separate ports): disabled gives 500 for /shows/%, /rjs/%zz, POST and PUT on /demo/sample-episode.mp3 and an unsatisfiable Range; active gives 400, 400, 405, 405, 416. BOTH STILL NEEDED.

## Task 1b: scripts/loadtest.mjs
- New: `--steps 1000,5000,10000,15000,18000`, `--pause`, `--help`, `--merge a.json b.json` (histogram-based percentiles, about 20 percent exact). Exit 1 above `--max-error-rate` (default 1) or when generator lag max is over 250 ms (JSON has `saturated`, `verdict`, `pass`); exit 2 for bad usage. docs/LOADTEST.md has a new Part 14 section.
- New test `npm run test:loadtest` (46 checks, exit 0); two deliberate mutations of `verdict()` made it fail, then restored.
- Local rig (`loadtest:local`, 25 and 300 listeners, 20 s): exit 0, 0 failed, lag max 12 ms at 300. 2,000 listeners: exit 1 (6.34 percent failed, lag max 1,538 ms, saturated) as designed. REDUCED STAGES ONLY: this does NOT prove 15,000 listeners.

## Task 1c: cache audit (new `npm run test:cache`, scripts/cache-audit.test.mjs, 51 checks, exit 0 after the fixes; docs/CACHE_AUDIT.md)
Before the fixes it FAILED 6 checks. Fixed:
1. now-playing had no backoff: 30 requests in an outage made 30 upstream calls and 10 requests against a hanging AzuraCast each waited 4 s. Now no new upstream call for min(cache period, 5 s) after a failed refresh (nowPlayingCache.ts).
2. proxy.ts matcher skipped `next-router-prefetch` and `purpose: prefetch`, so a page requested that way had NO CSP. The two `missing` conditions are removed.
3. `NOWPLAYING_STALE_SECONDS=` (empty) meant 0; empty now means default.
Confirmed unchanged: now-playing `public, max-age=3, stale-while-revalidate=5`, server cache 8 s (1-30), /api/image `public, max-age=60` (errors no-store), pages and /schedule not publicly cacheable with a fresh nonce each, song-requests never cached. `SONG_REQUESTS_TOTAL` default 60 per 10 min per process is very low for 15,000 listeners: documented, NOT changed (owner's decision).

## Task 1d: HLS player
Compared PlayerProvider.tsx with docs/HLS_AND_CDN.md: no mismatch, no code change. One caveat written into the doc: if a Chromium browser answers yes to `canPlayType("application/vnd.apple.mpegurl")` it takes the native path and skips hls.js retries (untested).

## Task 2: removals (typecheck/lint exit 0 after; full matrix NOT finished)
Tools (outside the project): knip (crashed on buffer allocation in this sandbox, no result), ts-prune, depcheck, jscpd, plus grep over src, scripts, docs, HANDOFF.
Removed, each defined and referenced nowhere else in either app (grep of src, scripts, docs): college-radio `showsOf` (data.ts; `showsOfRj` in siteContent is separate), `resetSiteContentCache`, `resetNowPlayingCache`; cr `useBusyKeys` (client.ts; only HANDOFF's C5 history line mentions it, left as history) and `EMERGENCY_STOP_PHRASE`.
Not removed: depcheck's `autoprefixer`, `postcss` (used by postcss.config) and `@types/react-dom` (not provably dead). jscpd found no clones in the website; cr has 3 small ones in admin routes (announcements/[id], emergency start/stop) and storage.ts, and 2 in browser test helpers: left, because merging permission/audit code or tests is not provably identical in behaviour. No exact duplicate test (list twin) found, none removed.
session14-37 tool folders and mutation scripts: nothing looks unused. session14-tools (matrix.sh, steps.txt, build-e2e.sh, run-mutation.sh) referenced by DEPLOY.md and HANDOFF; session15 run-random-mutations.sh, session35 mutate-library.sh, session37 mutate-emergency.sh protect the random, library and emergency safeguards (unique behaviour); session36 pgbouncer referenced by SUPABASE_NOTES.md. None is in package.json (manual tools). All kept.

## Task 3: final matrix, STOPPED PARTWAY (owner stop). Results that exist, in order (app script exit time):
```
cr build 0 35s
college-radio build 0 11s
cr typecheck 0 4s
cr test:parity 1 1s
cr test:smoke 0 1s
cr test:backend 0 1s
cr test:worker 0 9s
cr test:crossproc 0 11s
cr test:e2e 0 14s
cr test:admin 0 9s
cr test:website 0 6s
cr test:health 0 3s
cr test:security 0 7s
cr test:fuzz 0 82s
cr test:random 0 2s
cr test:control-port 0 38s
cr test:library 0 3s
cr test:emergency 0 45s
cr test:images 0 2s
cr test:dbcheck 0 10s
cr test:backup 0 7s
cr test:smoke:pg 0 2s
cr test:backend:pg 0 1s
cr test:worker:pg 0 10s
cr test:crossproc:pg 0 12s
cr test:e2e:pg 0 15s
cr test:admin:pg 0 10s
cr test:website:pg 0 6s
cr test:health:pg 0 4s
cr test:security:pg 0 9s
```
- The suite that was running when stopped has no result. Everything not listed has NO result after the changes.
- `cr test:parity` exit 1 there is an ENVIRONMENT failure: ECONNREFUSED 127.0.0.1:5432, PostgreSQL had stopped between tool calls. It was restarted (scram) after that line; parity was not rerun, so its result after the changes is unknown (baseline exit 0).
- Not run after the changes at all: the PostgreSQL suites if absent above, cr upgrade/proxy/tls/routing/ops suites, and all website suites (lint passed alone: exit 0 before the matrix; test, validation, config, schedule, http, hostile, canary, control-room, site, redesign). `test:loadtest` (exit 0) and `test:cache` (exit 0) were run alone before the matrix.

## NOT VERIFIED
Task 3 (results equal to baseline): NOT established. The Next 16.5.2 upgrade under the full matrix. The removals under the full matrix. 16.5.3 release notes. The `:pg` suites and website suites after the changes. A3, real AzuraCast HLS, any CDN, 15,000 listeners, Windows, Edge, Firefox, WebKit, phones, real PA, Piper, macOS, Node 26.

---

# Part 14, fourth attempt (18 Dec 2026): stopped by the owner during the baseline. NO code, test, migration or dependency was changed. Only this block and NEXT_SESSION_PROMPT.md are new.

## Real results (Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, 1 CPU)
- apt packages exit 0; Liquidsoap 2.4.5 .deb SHA-256 matched, install exit 0; throwaway PostgreSQL 16 started.
- `npm ci` and `npm run build` exit 0 in both apps. `npm audit`: 0 vulnerabilities in both.
- Baseline on unmodified code (app, script, exit code, time). 55 results, 2 non-zero:
```
cr typecheck 0 11s
college-radio lint 0 7s
cr test:parity 0 1s
cr test:smoke 0 1s
cr test:backend 0 1s
cr test:worker 0 10s
cr test:crossproc 0 11s
cr test:e2e 0 16s
cr test:admin 0 10s
cr test:website 0 7s
cr test:health 0 3s
cr test:security 0 7s
cr test:fuzz 0 80s
cr test:random 0 1s
cr test:control-port 0 46s
cr test:library 0 4s
cr test:emergency 0 46s
cr test:images 0 2s
cr test:dbcheck 0 10s
cr test:backup 0 7s
cr test:smoke:pg 0 1s
cr test:backend:pg 0 2s
cr test:worker:pg 0 10s
cr test:crossproc:pg 0 12s
cr test:e2e:pg 0 15s
cr test:admin:pg 0 12s
cr test:website:pg 0 6s
cr test:health:pg 0 5s
cr test:security:pg 0 9s
cr test:fuzz:pg 0 92s
cr test:random:pg 0 2s
cr test:library:pg 0 4s
cr test:emergency:pg 0 48s
cr test:images:pg 0 3s
cr test:dbcheck:pg 1 11s
cr test:backup:pg 1 13s
cr test:upgrade 0 12s
cr test:upgrade:pg 0 10s
cr test:proxy 0 5s
cr test:tls 0 2s
cr test:routing 0 66s
cr test:routing:azuracast 0 67s
cr test:ops-monitor 0 60s
cr test:ops-watchdog 0 36s
cr test:ops-venue-backup 0 86s
cr test:ops-monitoring 0 18s
cr test:ops-scheduled-backup 0 25s
college-radio test 0 1s
college-radio test:validation 0 0s
college-radio test:config 0 0s
college-radio test:schedule 0 19s
college-radio test:http 0 8s
college-radio test:hostile 0 25s
college-radio test:hostile:canary 0 20s
college-radio test:control-room 0 18s
```
- No result (not run, or stopped mid-run): college-radio test:site, college-radio test:redesign.
- `test:control-port` has no `:pg` script; do not count it.
- test:dbcheck:pg (54 passed, 1 failed) and test:backup:pg (59 passed, 1 failed): the failing check in each is the wrong-password one. Likely cause, NOT confirmed: this session's `initdb` used default (trust) authentication, so a wrong password is accepted. Rerun with `--auth-host=scram-sha-256`. No test was changed.

## NOT VERIFIED
Tasks 1-3 not started. The suites with no result. The cause of the two PostgreSQL failures. Everything listed as not verified in earlier parts.

---

# Part 14, third attempt (17 Dec 2026): stopped by the owner during the baseline. NO code, test, migration or dependency was changed. Only this block and NEXT_SESSION_PROMPT.md are new.

## Real results (Ubuntu 24.04.5, Node 22.23.5)
- apt packages, npm ci in both apps, npm run build in both apps: exit 0. Liquidsoap 2.4.5 .deb SHA-256 matched, installed. Throwaway PostgreSQL 16 started.
- Baseline on unmodified code, suites that finished before the stop (app, script, exit code, time). Anything not listed has NO result this attempt:
```
cr typecheck 0 6s
college-radio lint 0 3s
cr test:parity 0 1s
cr test:worker 0 8s
cr test:crossproc 0 9s
cr test:e2e 0 12s
cr test:health 0 2s
cr test:fuzz 0 55s
cr test:random 0 0s
cr test:dbcheck 0 10s
cr test:library 0 2s
cr test:control-port 0 40s
cr test:proxy 0 3s
cr test:tls 0 2s
cr test:routing 0 66s
cr test:routing:azuracast 0 67s
cr test:ops-monitor 0 59s
cr test:ops-watchdog 0 36s
```
- npm audit: 0 vulnerabilities in both apps.
- Found, not acted on: Next.js 16.5.1 (both apps) is affected by the 15 Dec 2026 security release; patched in 16.5.2; 16.5.3 is npm latest. See NEXT_SESSION_PROMPT.md.

## NOT VERIFIED
Tasks 1-3 not started. Remaining baseline suites. Everything listed as not verified in earlier parts.

---

# Part 14, second attempt (17 Dec 2026): "stopped by the owner again". NO code, test, document (except this block and NEXT_SESSION_PROMPT.md), migration or dependency was changed. Part 14 is still to do in full.

## Real results recorded this attempt (Linux, Node 22.23.5, npm 10.9.9, ONE CPU only)
- Environment: apt-get update exit 0; nginx 1.24.0, rsync 3.2.8, ffmpeg, icecast2, postgresql-16 installed (exit 0); Liquidsoap 2.4.5 .deb SHA-256 1e0233bf...b943 matched, install exit 0, `liquidsoap --version` = 2.4.5; throwaway PostgreSQL 16 initdb in /var/tmp/pgdata, role cr/crtest superuser, port 5432, started.
- `npm ci` exit 0 in cr and in college-radio. `npm run build` exit 0 in both (one at a time).
- cr typecheck exit 0. website lint exit 0. test:parity exit 0 (12 migrations, 21 tables, 162 columns, 5 foreign keys, 12 indexes, 18 CHECK lists identical).
- SQLite suites exit 0: test:worker, test:crossproc, test:e2e, test:health.
- test:fuzz: output ended "FUZZ OK" but its exit code was NOT recorded (the background runner died with the tool call).
- Not run or no exit code recorded: test:random, dbcheck, library, control-port, proxy, tls, routing, routing:azuracast, ops-monitor, ops-watchdog, ops-venue-backup, ops-monitoring, ops-scheduled-backup, and all website suites (test, validation, config, schedule, http, hostile, hostile:canary, control-room, site, redesign).
- So there is still NO complete Part 14 baseline. Part 13 below is the last complete result.

## Lessons for the next session
- Only 1 CPU. Start long runs with `setsid nohup script > log 2>&1 < /dev/null &`; a plain `&` job can die when the tool call ends and the exit code is lost. Write each exit code to a file.
- Tasks 1, 2 and 3 were not started. The audit findings in the first Part 14 block (below) are still only from reading code.

## NOT VERIFIED
Everything in the Part 14 task list, plus everything under Part 13 and the first Part 14 block below.

---

# Part 14 (17 Dec 2026): "stopped by the owner". NO code, test, document, migration or dependency was changed. This zip is the part 13 content plus this block and the new NEXT_SESSION_PROMPT.md. Part 14 is still to do in full.

## What happened
- Environment prepared: nginx, rsync, Liquidsoap 2.4.5 .deb (SHA-256 1e0233bf...b943 matched), PostgreSQL 16.15 throwaway cluster, `npm ci` exit 0 in both apps.
- Task 0 baseline: builds were started and were still running when the owner stopped the session. NO exit code was recorded for any build, typecheck, lint, parity or suite. There is no part 14 baseline; the part 13 block below is the last real result.
- Task 1 audit was only read, not run. Findings from reading college-radio code (not tested, may be incomplete):
  - /api/now-playing: server cache default 8 s (`NOWPLAYING_CACHE_SECONDS`, allowed 1-30, so it can be set outside the owner's 5-10 s range), one refresh at a time, stale up to 30 s. Browser header `public, max-age=3, stale-while-revalidate=5`.
  - /api/image/[name]: `public, max-age=60`, strict name pattern, fails with `no-store`.
  - /api/song-requests: in-memory rate limiter (per instance only), cross-site check, body cap.
  - /schedule and the layout are `force-dynamic` (no page cache); sitemap too.
  - scripts/loadtest.mjs (college-radio) has --listeners/--ramp/--duration, error-rate exit 1 and a generator-lag warning, but NO --steps ramp, NO saturation exit code and NO way to combine instances. loadtest-local.mjs has --steps (local rig only). docs/LOADTEST.md exists.
  - Next.js is ^16.5.1 in both apps (lock installed 16.5.1). Whether a newer security release exists was NOT checked.
- Tasks 2 and 3: not started.

## NOT VERIFIED
Everything in the part 14 task list. Also everything listed under part 13 below.

---

# Part 13 (17 Dec 2026): "wip". All 18 listed SQLite suites pass; the upgrade test passes on SQLite and PostgreSQL. A3 is still open (no code changed for it).

## Real results (Linux, Node 22, Liquidsoap 2.4.5 with the expected SHA-256, PostgreSQL 16.16 throwaway cluster, final code)
- Part 12 zip unzipped fresh: `npm ci` and `npm run build` exit 0 in both apps.
- SQLite, exit 0: test:worker, crossproc, e2e, health, fuzz, random, dbcheck, library, control-port, proxy, tls, routing, routing:azuracast, ops-monitor, ops-watchdog, ops-venue-backup, ops-monitoring, ops-scheduled-backup.
  - First runs that did not pass: tls exit 2 (no nginx), proxy exit 1 (no nginx, then the stale request below), ops-scheduled-backup exit 2 (no rsync). Passing after installing nginx and rsync and the fix.
- New: test:upgrade exit 0 (60/60), test:upgrade:pg exit 0 (60/60), each run twice.
- Also run: test:backup exit 0 (60/60), test:backup:pg exit 0 (60/60), includes restoring an old-format backup without images.tgz. cr typecheck exit 0.

## Changes (tests only: no application source, no migration, no dependency)
- cr/scripts/proxy-test.mjs :: its song request sent `contact: ""`, refused (422) since Part 8 requires an email or mobile. Now sends `email`. No assertion changed.
- cr/scripts/upgrade-test.ts (new), cr/package.json :: `test:upgrade`, `test:upgrade:pg`.
  - Builds 001-011 with the app's own getDb()/migrate(), puts data in every table (259 rows), backs up with backup.mjs, upgrades with a real `next start`, compares every row, starts again, signs in three old users, uploads pictures to old RJ/show/podcast rows, restores the backup with `--force`, upgrades again.
  - Mutation check: with `UPDATE rjs SET bio = '';` added to 012, both fail on "row counts and contents unchanged". Migration files restored afterwards.
- No application fault found in the upgrade or the restore.

## Which install step
Running the part 11 or 12 build: nothing to install or rebuild. Coming from an older build: back up, copy the files over `RJS`, `npm.cmd run build` in BOTH apps, restart. `node setup.mjs` is not needed.

## NOT VERIFIED
A3 on a real browser. Your own database (the upgrade used generated data). Upgrade with the embedded queue worker running (the test sets WORKER_MODE=external so only the upgrade can change rows). The new upgrade test on Windows (written for Linux, like the other server tests). Browser suites, website suites, parity, npm audit and the other PostgreSQL suites were not rerun this part (application source unchanged). Piper. nginx in Docker, real certificates, systemd timers on a real host. Windows, Edge, Firefox, WebKit, phones, real hardware, real PA, real AzuraCast (routing:azuracast is a local harness), Node 26, macOS.

---

# Part 12 (17 Dec 2026): "wip". The PostgreSQL tests pass (Piper excepted: skipped). A3 is still open: the owner has not tried it yet.

## Real results (Linux, Node 22, PostgreSQL 16.15 throwaway local cluster, Liquidsoap 2.4.5)
- Part 11 zip unzipped fresh: `npm ci` and `npm run build` exit 0 in both apps.
- Exit 0: test:parity (12 migrations, 21 tables, 162 columns identical, includes 012).
- Exit 0: smoke:pg, backend:pg, worker:pg, crossproc:pg, e2e:pg, admin:pg, website:pg, health:pg, security:pg, fuzz:pg, csp:pg, random:pg, backup:pg (60/60), dbcheck:pg (55/55), library:pg (131/131), emergency:pg (100/100, parts A and B), images:pg (23/23).
- Exit 2 = SKIPPED, not passed: piper:pg (no voice model: the host that serves the voices is blocked here).
- After the test edit: images (sqlite) exit 0, emergency (sqlite) exit 0 (100/100), cr `typecheck` exit 0.
- Images on PostgreSQL: upload, replace, remove and item delete are covered by images:pg; backup and restore including pictures by backup:pg.
- emergency and emergency:pg first exited 1 with Ubuntu's Liquidsoap 2.2.4, which cannot load cr-routing.liq. With the official 2.4.5 .deb (same SHA-256 as recorded in docs/LIQUIDSOAP.md) both pass. No code change.
- No application fault found on PostgreSQL.

## Changes this part (no application source, no migration)
- cr/package.json :: new script `test:images:pg`.
- cr/scripts/images-test.ts :: now drops its throwaway database and temp folder at the end. No assertion changed.

## A3 (dropdowns): OPEN
Not tried by the owner, so no code was changed. The cause is still unproven and the polling check is not evidence (see part 11). Try:
1. In Chrome, open the Control Room (http://localhost:3000), sign in and press Ctrl+F5.
2. On Announcements, Audio library, Text-to-speech and Schedule, open each dropdown and pick another option.
3. Wait 10 seconds: the list must open, stay open while choosing, and keep your choice.
4. Repeat on Random announcements, Song requests, Emergency output and Activity log, then do steps 1 to 4 in Edge.
5. If one fails, note browser + version (chrome://settings/help or edge://settings/help), page, and: does not open / closes by itself / options cannot be clicked / choice does not stick.

## Which install step
Already running the part 11 build: nothing to rebuild (only tests and notes changed). Coming from an older build: copy files over `RJS`, back up, `npm.cmd run build` in BOTH apps, restart. `node setup.mjs` not needed.

## NOT VERIFIED
A3 on a real browser. Piper (both databases). Windows, Edge, Firefox, WebKit, phones, real hardware, real PA, real AzuraCast, Node 26, macOS. Upgrade of an existing PostgreSQL database that already holds data through migration 012 (tests use new databases). Browser and website suites were not rerun this part (application source unchanged); their last results are in part 11.

---

# Part 11 (17 Dec 2026): "wip". All builds and all listed tests pass on the code in this zip. Still wip for ONE reason: A3 (dropdowns) is unproven.
## Real results (final code, Linux, Node 22, Chromium)
- Exit 0: both `build`, cr `typecheck`, website `lint`, `npm audit` both (0 vulnerabilities).
- cr exit 0: test:smoke, backend, security, admin, website, csp, backup, images, manual-fixes:browser, pages:browser, library:browser, emergency:browser, redesign:browser, overflow:browser, `DD_WIDTHS=390 test:dropdowns:browser`.
- website exit 0: test:config, http, hostile, validation, schedule, `npm test`, test:site, test:control-room, test:redesign (177 checks).
## Changes this part
- [A2] cr/src/components/NowPlayingCard.tsx :: clicking Monitor before the first /api/station answer said "There is no stream to monitor. Connect AzuraCast". Now says it is still loading (or shows the load error); the demo-mode note waits for data.
- [C4] college-radio/src/app/page.tsx :: home podcast grid was 3 columns from 768 px, title column was 64 px at 768 and 144 px at 1024. Now 1 / 2 (lg) / 3 (xl).
- [C4] college-radio/src/components/ui.tsx, ProgrammeSchedule.tsx :: ON AIR badge broke onto two lines at 360 px. Badge is nowrap, its row wraps.
## Test changes (no assertion removed or weakened)
- manual-fixes-browser.mjs: added two checks for the loading click (holds /api/station); waits for station data before the existing "stream plays" click.
- emergency-browser.mjs: the deliberate renamed-file upload logs a 415. Added assertions for that response and for its one console line, and take that line out of `errors` there. The final strict "only the 409" assertion is unchanged.
- redesign.e2e.mjs: added 4 C4 checks (title width at 768/1024/1366, badge height at 360); mock Control Room got an `onAirAllDay` switch, off by default. The blind-written part 10 checks needed no selector changes.
## Screenshots
Website: 11 routes x 360/768/1024/1366/1440/1920 with mock content and pictures; no sideways scroll, footer at the bottom on every one; looked at. Loader and schedule/on-air picture + placeholder looked at. Control Room: all 12 pages x the same six widths; looked at, nothing to fix.
## Mutation checks
- FAIL on pre-fix zip: test:images (first upload check); emergency A4 (empty-state text, upload box); redesign.e2e loader/motion blocks (no loader element), spacer-with-player, request spinner.
- FAIL on pre-fix zip but weak: test:overflow:browser fails only its 72 "centred and capped" checks (needs `data-testid=page-content`); its sideways-scroll and inert checks pass there. Six-width overflow checks in redesign.e2e pass there (36/36): regression guards.
- New part 11 checks were run against the unmodified part 10 code first and failed: A2 loading click; C4 title width 64 px / 144 px; C4 badge 40 px tall. (On the pre-fix zip the C4 width checks find no matching cards and the badge check passes, so part 10 is the valid baseline for these.)
- DOES NOT FAIL: the dropdowns polling check. 109/109 at 1366 on the pre-fix zip, and 109/109 on part 11 code with only the `usePoll` change reverted.
## What is left
- A3. **The cause is still unproven.** The fault has never been reproduced here, and the polling check cannot tell old from new code, so it is not evidence for the `usePoll` change. Needs the owner to try dropdowns on Windows Chrome/Edge. If it still fails: record browser + version, the page, and which of these happens: list does not open / opens and closes by itself / options cannot be clicked / choice does not stick. Only then consider a custom Select.
## Which install step
Copy files over `RJS`, then `npm.cmd run build` in BOTH apps and restart. `node setup.mjs` not needed. Back up first (`node scripts/ops/backup.mjs`): migration 012 runs on first start.
## NOT VERIFIED
A3 on a real affected browser. PostgreSQL (test:parity and every :pg test). Windows, Edge, Firefox, WebKit, phones, real hardware, real PA, real AzuraCast, Piper, Node 26, macOS. Test suites not on the part 11 list (e.g. worker, fuzz, library, emergency non-browser, ops-* other than test:backup, tls, piper) were not run.

---

# Part 10 (17 Dec 2026): "wip". Phase 1 (fixes) done except the items listed; Phase 2 (tests) only PARTLY run. Stopped by the owner.
## Real results (exit codes, code in this zip)
- cr `typecheck` 0 and website `lint` 0 (after the last code edit). cr `build` 0 (after all code edits). Website `build`: NOT RUN.
- cr `test:images` (NEW, A1) 0, 23 checks. cr `test:overflow:browser` (NEW) 0, 222 checks (six widths x 12 pages, drawer-then-widen clears inert, drawer closes on navigation; screenshots of CR at 360 and 1920 looked fine).
- cr `test:dropdowns:browser`: full run hit my 290 s limit (exit 124, 165/166 passed, the last one was the timeout). With `DD_WIDTHS=1366` it passed 0, 109/109, INCLUDING the never-run "no select/option node is re-created over 11 s of polling" check. `DD_WIDTHS=390` NOT RUN.
- NOT RUN AT ALL this part: cr test:smoke, backend, security, admin, website, csp, backup, manual-fixes:browser, pages:browser, library:browser, emergency:browser, redesign:browser, test:parity/:pg; website build, test:config, http, hostile, validation, schedule, `npm test`, test:site, test:control-room, test:redesign; `npm audit` both apps; screenshots of the website; ALL mutation checks (new tests were not run against the pre-fix zip).
## Changes (label: [ITEM] path :: what)
- [A3] cr/src/lib/client.ts :: `usePoll` no longer sets React state when the response text is unchanged (re-rendering during an open native <select> popup can close it). Cause for the owner's Windows Chrome/Edge fault is STILL UNPROVEN (not reproduced in Chromium; the 11 s polling check passed on this code; not run on the old code). AppShell `inert` was already reset on navigation and at >=1024 px (checked by reading, and by overflow-browser). No custom Select built.
- [A1] college-radio: `Programme.art?` (lib/data.ts), set from the show image in lib/siteContent.ts; ProgrammeSchedule cards show picture or initials placeholder (`data-testid=schedule-placeholder`); OnAirNow shows the current show's picture or placeholder (`onair-picture` / `onair-placeholder`). PodcastArchive already used PodcastCard (picture/placeholder). Untested in a browser; website not built.
- [C5] college-radio/src/app/globals.css + layout.tsx :: CSS-only first-load brand loader (`data-testid=boot-loader`, fixed, pointer-events none, fades out after 0.7 s, display none under reduced motion). Untested.
- [C5] Player buffering indicator and mobile-menu transition ALREADY existed (PlayButton spinner and "Connecting...", `surface-in` on the menu); no change.
- Website per-route loading.tsx: NOT added, on purpose (would break 404/redirect, see part 9 finding 2).
- [Tests, NEW] cr/scripts/images-test.ts (`npm run test:images`); cr/scripts/overflow-browser.mjs (`npm run test:overflow:browser`); `test:dropdowns:browser` added to package.json; dropdowns-browser.mjs got `DD_WIDTHS` env (first width creates the clips).
- [Tests, EXTENDED, nothing weakened] cr/scripts/emergency-browser.mjs: A4 empty state (text + Audio library link + upload box), upload with no file, renamed non-audio refused, real upload chosen and saved (NOT RUN). college-radio/scripts/redesign.e2e.mjs: six-width overflow on 6 routes, loader, reveal leaves no class/hidden block, CLS < 0.1, reduced motion, JS off, MiniPlayer spacer vs footer, request button spinner (NOT RUN; the selectors #title/#artist/#email and the route glob `**/api/song-requests` were written from reading, never executed).
- [Docs] MANUAL_TESTING.md: one manual check per item A1 to C5 appended (the B1 examples there, e.g. `098765-43210` accepted, were NOT re-verified this part).
## Not done
C4 flex/grid audit of the WEBSITE (CR looked fine at 360 and 1920 only; the `page-content` gap-4 wrapper did not show doubled spacing on /, /library). Website screenshots. All of Phase 2 listed above. Owner click-through list is the one in part 9 below plus MANUAL_TESTING.md.
## Which install step
Copy files over `RJS`, then `npm.cmd run build` in BOTH apps and restart. `node setup.mjs` not needed. Back up first (`node scripts/ops/backup.mjs`): migration 012 runs on first start.
## NOT VERIFIED
PostgreSQL (parity and every :pg test), real hardware, Windows Chrome/Edge, Firefox/WebKit, phones, real PA, real AzuraCast beyond the owner's Docker test, Piper, Node 26, macOS, and everything under "NOT RUN" above.

---

# Part 9 (17 Dec 2026): "wip". Stopped early by the owner; nothing below ran after the last edit except what is listed.
Inputs: part 8 wip zip, original task list (attached as 5f302018-attachment.txt, not 03d0cb72), pre-fix zip (ilead-radio-redesign-final) WAS available this time (unpacked beside the work, used for old-code proofs).

## Real results (exit codes, run on the code in this zip unless noted)
- website: `lint` 0; `build` 0; `test:redesign` 0 (127/127; run twice, see 1); `test:config` 0 (18); `test:http` 0 (48); `test:hostile` 0 (69); `npm test` 0 (after logic.test.mjs fix); `test:validation` 0; `test:schedule` 0 (21). NOT re-run after the part 9 edits: `test:site`, `test:control-room` (both passed in part 8; the only part 9 website edits are in test files).
- cr: `typecheck` 0; `build` 0 (after loading.tsx change); `test:smoke` 0; `test:backend` 0 (18); `test:admin` 0 (22); `test:website` 0 (98); `test:csp` 0 (30); `test:security` 0 (71, after the loading.tsx fix, 2 failures before it); `test:backup` 0 (60, was 49+1 failed); `test:manual-fixes:browser` 10/10 PASS.
- NOT run in part 9: cr `test:redesign:browser`, `test:pages:browser`, `test:library:browser`, `test:emergency:browser` (they passed in part 8 BEFORE the loading.tsx move: RERUN, the skeleton now only exists on announcements/library/schedule/monitoring), cr `test:redesign` (smoke-style), `npm audit` both apps, `test:parity` and every `:pg` variant (no PostgreSQL here), `dropdowns-browser.mjs` AFTER its last edit (see 4).

## Findings
1. Website `test:redesign` mobile-menu failure from part 8: NOT reproduced. Two runs (one with a fresh build) passed every mobile-menu check. Cause unproven; most likely a stale `.next-redesign` build or the hydration race. No code change. The only failures seen were the song-request steps, which legitimately needed `#email` (test fixed, see changes).
2. REAL REGRESSION FOUND AND FIXED: part 7's `cr/src/app/(app)/loading.tsx` wrapped every page in Suspense, so the role guards (`redirect("/")` in users, random, tts, emergency, content, logs, requests pages) answered 200 instead of 307 (security-test "page /users redirects operator and rj home" failed). Nothing leaked (the client view's API call is still 403) but the guarantee changed. Fix: skeleton moved to `src/components/RouteLoading.tsx`, and `loading.tsx` re-exports it ONLY in announcements, library, schedule, monitoring (no role guard). security-test 71/71 after. Same rule applies to the website: never put loading.tsx above a page that must 404/redirect.
3. A2 "Monitor web stream": code is correct (plays; blocked origin gives "The browser blocked this stream..."; 404 gives "Could not play the stream..."; no stream gives "There is no stream to monitor..." and the button is not disabled). The existing test failed only because it clicked before React hydrated: fixed with a networkidle wait, and extended with blocked-origin and no-stream cases (cr/scripts/manual-fixes-browser.mjs). Old-code failure of these NOT shown (prefix tree was only built for A3).
4. A3 dropdowns: NOT REPRODUCED in Chromium. New `cr/scripts/dropdowns-browser.mjs` (run: `PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright node scripts/dropdowns-browser.mjs` after `npm run build`; not yet in package.json) opens every page at 1366 and 390 px: nothing inert, nothing covers a select, option text contrast >= 4.5, a keyboard change to another option works and sticks after 1.5 s. 191/191 passed on the NEW code AND 191/191 on the PRE-FIX code (so it does not prove a fix; it shows Chromium headless has no fault). Found 22 selects: announcements 2, library 3, schedule 3, requests 1, random 7, logs 3, tts 1, emergency 1 (dashboard, monitoring, content, users: 0; content/users have none until a form or dialog opens, NOT covered). LAST EDIT, NEVER RUN: a check that no select/option node is re-created over 11 s of polling (an open native popup closes when its nodes are replaced: leading remaining hypothesis for "cannot select" on the owner's Windows Chrome/Edge). Also untested: real mouse open of the popup (headless cannot show it), Firefox/WebKit, `inert` left on after the mobile drawer is opened then the window widened (AppShell `inert={open}`). Do not replace selects with a custom component until one of these is shown to fail.
5. Pre-fix cr (`ilead-radio-redesign-final`) already had `:root{color-scheme:dark}`; part 7 added `.input{color-scheme:dark}` and explicit option colours (marked UNCONFIRMED in globals.css).
6. B1: `request-validation.test.mjs` run on the OLD requestValidation.ts fails with a real assertion ("refused email test@test.com"): valid old-code proof. New code passes.
7. Backup/restore of images: ops-backup-test now has 60 checks incl. images; run against the old tree it fails ("no such column: image"). 

## Test changes this part (all legitimate)
- college-radio/scripts/redesign.e2e.mjs: fills `#email` before sending (both the success and the 503 step); ADDED a check that `test@test.com` is refused inline.
- college-radio/scripts/logic.test.mjs: the valid-request case now includes `email`; ADDED an assertion that a request with neither email nor mobile is refused.
- cr/scripts/ops-backup-test.mjs: directory listing now includes images.tgz (assertion updated, not weakened); ADDED images checks (manifest, restore byte-for-byte, old images moved aside, flipped byte, missing archive, forged hash, hostile symlink archive, old-format backup restores and keeps the target's images).
- cr/scripts/manual-fixes-browser.mjs: hydration wait; ADDED A2 blocked/no-stream cases.
- cr/scripts/dropdowns-browser.mjs: NEW.

## Still to do (in this order)
1. Rerun the four cr browser tests (pages, library, emergency, redesign:browser ~280 s) because of the loading.tsx move; rerun website test:site and test:control-room; `npm audit` both apps. Rebuild first, always.
2. Run dropdowns-browser.mjs once (the new polling check); if it fails, that is the A3 cause: fix it. Then try Firefox/WebKit if installable and the drawer-then-resize case. Add the script to package.json as `test:dropdowns:browser`.
3. Phase 1 leftovers: C4 audit and screenshots at 360/768/1024/1366/1440/1920 (both apps; check the CR `page-content` gap-4 wrapper), horizontal-overflow check in existing browser tests, website first-load loader, mobile-menu/dropdown transitions, player buffering indicator, A1 pictures on OnAirNow/ProgrammeSchedule/PodcastArchive, per-route website loading.tsx only with a test that unknown ids still 404 (see finding 2).
4. New tests that fail on old code and pass on new: A1 (valid upload, wrong type, oversize, renamed exe, replace deletes old file, hidden item's image not served), A4 (emergency upload-and-choose; update emergency-browser.mjs), scroll reveal (reduced motion, JS off, no overflow, no CSP errors), MiniPlayer spacer, spinners. A2 old-code proof (prefix is unpacked only if you re-unzip it).
5. MANUAL_TESTING.md update (NOT done in part 9), owner click-through (below), final handoff.

## Owner click-through (what to click, once the fixes are in the final zip)
Header: no "6/12" tag in the sidebar. Dashboard: press "Monitor web stream": it connects and plays, or shows a reason in red/white text. Any dropdown (Library, Schedule, Requests, Random, Logs, TTS, Emergency): open and pick another option; tell us what exactly fails (list does not open / cannot click / value reverts) and in which browser. Emergency: with no clips, an explanation and a link to the Audio library, and an upload box. Website /request: dummy emails (test@test.com) and fake mobile numbers (9999999999) are refused with a message; Email and Mobile are separate, one is required.

## Which install step
Copying the new files over `RJS` and then `npm.cmd run build` in BOTH `cr` and `college-radio` plus a restart is enough: no new dependencies, `.env.local` and the database are untouched. Migration 012 (image column) runs automatically on the first start of cr, so take a backup first (`node scripts/ops/backup.mjs`). `node setup.mjs` is not needed.

## NOT VERIFIED
Everything on real hardware, real AzuraCast 0.23.7 beyond the owner's own Docker test, real PA, Piper, Node 26, macOS, phones, Windows Chrome/Edge/Firefox/WebKit, PostgreSQL (test:parity and all :pg tests), and the items listed as not run above.

---

# Part 8 (17 Dec 2026): "wip". See the bottom of this block for exact results.
RAN after the last code edit unless stated (cr rebuilt with `npm run build` before browser tests: THE BROWSER TESTS DO NOT BUILD, always rebuild first):
- cr `test:pages:browser` 0 (48); `test:library:browser` 0 (103); `test:emergency:browser` 0 (28); `test:csp` 0 (30); `test:redesign:browser` 0 (97/97, needs ~280 s; an earlier run listed 121 checks on a stale build, not investigated).
- cr `test:parity` FAILED exit 1: needs PostgreSQL on 127.0.0.1:5432, none in the sandbox. NOT VERIFIED.
## Part 8 website results (builds done after last code edit)
- website `npm run build` 0; `test:site` 0 (90 checks, after test fix below); `test:control-room` 0 (22); `test:redesign` FAILED exit 1 (38/54): "mobile menu: opens with 7 links", "nothing overflows", then a 30 s click timeout on the mobile nav. UNRESOLVED. A hand-run in plain Chromium (390 px, wait for networkidle, click Toggle menu) showed the menu opens with 7 links, so the failure is probably the test clicking before React hydrates (race), but it was NOT shown to be flaky or pre-existing, and my changes to Header (scroll state) / Reveal / spacer could be involved. Next session: rerun `test:redesign` alone, add a hydration wait to `go()` if it is a race, otherwise find the cause. Do not weaken assertions.
- Test change, legitimate: college-radio/scripts/site.e2e.mjs now fills `#email` before "Send request" (at least one contact is required).
- NOT run in part 8: website `test:redesign` after fix, `test:hostile` and `test:http` (they passed in part 7 before later edits; rerun), `npm test` (logic/smoke/check-links), cr tests other than the five browser ones above (test:redesign, test:smoke, backend, security, ops-backup etc.), `npm audit` both apps, test:parity (needs PostgreSQL).
- A3 dropdown fault still NOT reproduced; no Firefox/WebKit run. Scroll reveal, spinners, skeletons, A1 pictures, A2 monitor have NO dedicated new tests yet.
- Background processes die when a bash call returns: start a server and the browser script in the SAME call.
- Playwright is at /opt/npm-tools/node_modules/playwright (not in the apps' node_modules).

## Part 8 changes
- [C5] Pending/disabled states: PresetsPanel save, PronunciationDictionary add (busy + Spinner), RequestsView move buttons and LibraryPanel Activate/Archive/Restore (disabled + aria-busy per row). Website: RequestForm Sending spinner; Header gets `data-scrolled` + shadow after 8 px scroll (no animation).
- [C4] LibraryPanel expiry input and PresetsPanel select: `max-w-full` added to the fixed widths. ActivityLog table: `[overflow-wrap:anywhere]` on text cells and `px-2` cells (the wider page padding made /logs overflow 6 px at 1440; real finding from the redesign browser test). NOTE: after the rebuild the overflow was gone; it is unproven which of the two changes was needed.
- Website per-route loading.tsx: NOT ADDED on purpose. A loading.tsx above `rjs/[id]`, `shows/[slug]`, `podcasts/[id]` wraps the page in Suspense and an unknown id could then answer 200 instead of 404. Revisit only with a test.
- [Tests changed, legitimate: the new route skeleton shows first] cr/scripts/library-browser.mjs (wait for heading and `#ann` before checking), emergency-browser.mjs (wait for heading), redesign-browser.mjs (drawer closed checks use `until`: the drawer now slides out over 200 ms, visibility changes at the end).
- Website tests changed earlier in part 7: see below.

---

# Part 7 (16 Dec 2026): "wip". Only `tsc --noEmit` ran (cr typecheck exit 0, website lint exit 0, after all edits below). No build, test or browser run. All changes UNVERIFIED in behaviour.
- [C4] [MODIFY] college-radio/src/components/MiniPlayer.tsx :: returns fragment: fixed bar + in-flow `h-20` aria-hidden spacer (`data-testid=miniplayer-spacer`), only when bar shows. Finishes the part 6 footer fix.
- [C3] [MODIFY] cr/src/components/AppShell.tsx :: `main` padding fluid `clamp(0.75rem,2.5vw,2.5rem)`; children wrapped in `data-testid=page-content` (mx-auto, max-w-[100rem], min-w-0, column gap-4). CHECK: the extra gap-4 flex wrapper may double spacing with pages' own `space-y`/mb: look at screenshots.
- [C5] [MODIFY] cr Sidebar.tsx (drawer `transition-[transform,visibility]` below lg), ConfirmationDialog.tsx (fade/pop-in, Spinner in busy button), NotificationSystem.tsx (toast-in), globals.css (keyframes inside the no-preference block).
- Decision: CR header clock stays 24-hour (operator convention); C2 is website only.
- A5 checked by reading: Sidebar no longer shows a count.
- [C5] [NEW] college-radio/src/components/Reveal.tsx; [MODIFY] layout.tsx (mounts `<Reveal />`), globals.css :: the CSS `animation-timeline: view()` rule is REMOVED. One IntersectionObserver; only `main section, main article` starting below the fold get `reveal-pending`; plays once; classes removed after 600 ms; 4 s fallback reveals everything; off under reduced motion; no JS = nothing hidden. Needs: browser test (reduced motion, JS disabled, no overflow, no CSP errors).
- [C5] [NEW] cr/src/app/(app)/loading.tsx :: skeleton route loader. (Website: deliberately NO root loading.tsx.)

## STILL TO DO (carry to part 8)
C3 check screenshots (website + CR at 360/768/1024/1366/1440/1920). C4 audit (LibraryPanel `!w-36`, PresetsPanel `!w-52` at 360px). C5: more loading.tsx (website per-route only, not root), first-load loader, button spinners (login, AnnouncementUploader, TTSPanel, EmergencyView, ContentView, LibraryPanel/RequestsView/PresetsPanel/Pronunciation/Schedule actions; use `Spinner`/`useBusyKeys`), NowPlayingCard/StationStatusCard/EmergencyView skeletons, player buffering, header-on-scroll. A1: check OnAirNow/ProgrammeSchedule/PodcastArchive. Checks of A3, A4, C1. Phase 2 entirely (tests, builds, audit, MANUAL_TESTING.md).

## Part 7, second chunk (typecheck cr exit 0, website lint exit 0 after these edits; nothing else run)
- [A2] [MODIFY] cr NowPlayingCard.tsx :: Monitor button no longer `disabled` without a stream: click shows a reason in the `role=alert` line; spinner while connecting; `aria-busy`; SkeletonRows while station data is still null (before: "No track information available." flashed). Any test that expects the button disabled with no stream must be updated (grep found none in scripts/).
- [A1] [MODIFY] cr/docker-compose.yml (`MAX_IMAGE_MB: ${MAX_IMAGE_MB:-2}`), cr/docs/DEPLOY.md (images.tgz in backup contents).
- [A1] [MODIFY] website rjs/[id], shows/[slug], podcasts/[id] pages: width/height on pictures, host photo lazy + dimensions (alt stays "" because the name is next to it); PodcastCard: initials placeholder when no art (`data-testid=podcast-placeholder`); home Featured shows: picture or placeholder (`data-testid=show-picture`) from `data.shows` by slug. NOT CHECKED: OnAirNow, ProgrammeSchedule, PodcastArchive.
- [B1] checked by reading requestValidation.ts against the task list: email shape/TLD, dummy + disposable lists, consecutive dots, keyboard-mash, Indian mobile rules (prefixes, 6-9, repeats, sequences) all present; no MX lookup (decision: not added). Not run.

## Part 7, third chunk (final state of part 7, "wip")
RAN (real exit codes): cr `npm ci` 0; cr `npm run typecheck` 0; website `npm run lint` 0 (after the last code edit); cr `npm run build` 0 and website `npm run build` 0 (built BEFORE the last small edits? No: builds ran after the spinner/skeleton/A1 edits; nothing code-side changed afterwards except tests); website `test:config` 0 (18 passed); `test:http` 0 (48 passed) and `test:hostile` 0 (69 passed) AFTER updating tests; new `scripts/request-validation.test.mjs` 0 (38 checks) on new code.
FOUND: Playwright Chromium LAUNCHES in the sandbox (`chromium.launch()` ok), so browser tests CAN be run next session. No browser test, screenshot or other cr test was run in part 7.
- [C5] Spinners: login, AnnouncementUploader, ContentView picture buttons, EmergencyView upload (now also disabled while busy), TTSPanel generate, ConfirmationDialog. Skeletons: StationStatusCard, RandomView, EmergencyView first load, NowPlayingCard.
- [Tests changed, legitimate (separate Email/Mobile fields)] college-radio/scripts/http.test.mjs (default `song()` sends `email: "listener@gmail.com"`; forward test sends `email: "a@b.co"`, still expects wire `contact === "a@b.co"`), hostile.test.mjs (default song() sends `email`), logic.test.mjs (`errors.email` instead of `errors.contact`; NOT RUN: its `npm test` chain was not run).
- [NEW test] college-radio/scripts/request-validation.test.mjs (B1). Its failure on OLD code was attempted: it exited 1 on the original zip but the error shown was a Node module-loading crash, not a logic failure; NOT a valid "fails on old code" proof. Redo properly (e.g. run it in a copy of the original with a stub for the old API, or assert on old-code output).
- A3 and A4 and C1: A4 and C1 code present (empty-state text + upload in EmergencyView; `img-src`/`media-src` include the station origin in cr/src/lib/csp.ts). A3 NOT reproduced; no browser run.
- NOT run at all: cr tests (`test:redesign`, `:browser` ones, `test:library:browser`, `test:pages:browser`, `test:emergency:browser`, `test:csp`, parity, backup/ops test), website `test:site`, `test:redesign`, `test:control-room`, `npm audit` both apps, `npm test` (logic/smoke/check-links) in the website.
- Known tests to update/extend in Phase 2: cr/scripts/ops-backup-test.mjs (images.tgz now in backup dir), emergency-browser.mjs (upload-and-choose), any test using the removed 12/24-hour toggle or the old CSS reveal, `site.e2e.mjs`/`control-room.e2e.mjs` (`#email` field).

---

# Manual-testing fixes, part 6 (16 Dec 2026): STOPPED EARLY BY THE OWNER. "wip". NOTHING RUN OR TESTED. All changes UNVERIFIED.
Only a few edits were made. `npm ci` ran in both apps (node_modules is NOT in the zip). No typecheck, build, test or browser was run.

## Changes (label: [ITEM] [NEW|MODIFY] path :: what)
- [C3] [MODIFY] college-radio/tailwind.config.ts :: spacing `page-margin` changed from 20px to `clamp(1rem, 3vw, 3rem)`. Header, MiniPlayer, DemoBanner (which use `px-page-margin`) now align with `main` and Footer. ProgrammeSchedule's `-mx-page-margin` bleed follows the same value (check it at 360px).
- [C3] [MODIFY] college-radio/src/app/layout.tsx, components/Footer.tsx, components/Header.tsx :: `px-[clamp(1rem,3vw,3rem)]` replaced by `px-page-margin`.
- [C4] [MODIFY] college-radio/src/components/Footer.tsx :: `pb-28` -> `pb-gutter-xl`. This REMOVES the space that kept the footer clear of the fixed mini player. MiniPlayer still needs a spacer (an `aria-hidden` block of about 80px rendered only when the bar is shown) or the bar will cover the footer while playing. NOT DONE. Header.tsx mobile menu panel still has `pb-28` (fine, separate).
- [C5] [NEW] cr/src/components/Spinner.tsx :: `Spinner`, `Skeleton`, `SkeletonRows` (not used anywhere yet).
- [C5] [MODIFY] cr/src/lib/client.ts :: new export `useBusyKeys()` (track/isBusy/busyWithin) (not used anywhere yet). Generic `<T,>` arrow in a .ts file: check it compiles.
- Parts 1 to 5 changes (below) are still unverified.

## NOT DONE (everything else in Phase 1 and all of Phase 2)
C3 Control Room (AppShell `main` still `p-3 md:p-4`, no max width). C4 audit. C5: loading.tsx skeletons (none on website root), first-load loader, button spinners/pending states (list in the prompt), skeletons, player buffering, dialog/toast/drawer transitions, header change on scroll, and REPLACING the CSS `animation-timeline: view()` scroll reveal in college-radio globals.css with ONE shared IntersectionObserver hook (plan: client component mounted in layout; on route change, only elements below the fold get a "pending" class (opacity 0, translateY), one observer adds "in" once, then both classes are removed so no transform is left behind; skip entirely under reduced motion; fallback timer so nothing stays hidden). A1 leftovers (detail pages width/height/alt, show host photo, PodcastCard placeholder, home Featured shows pictures, MAX_IMAGE_MB in cr/docker-compose.yml, images.tgz in DEPLOY.md). Checks of A2, A3, A4, A5, B1, C1. All tests, builds, audit, MANUAL_TESTING.md update.
Decision made (not yet applied): keep the Control Room header clock 24-hour (operator convention); C2 is about the website. Say so in the final handoff.
A2 idea: make the Monitor button not `disabled` when there is no stream; clicking shows the reason.

## NOT VERIFIED
Everything. Plus the earlier list: Windows, Edge, Firefox, phones, real AzuraCast 0.23.7, real PA, Piper, Node 26.

---

# Manual-testing fixes, part 4 (16 Dec 2026): PHASE 1 IN PROGRESS. NOTHING RUN OR TESTED. All changes UNVERIFIED.
Order of work is in NEXT_SESSION_PROMPT.md. The original task file (b35d4580-attachment.txt) was NOT attached this session; work is from the prompt and this handoff only.

## Changes (label: [ITEM] [NEW|MODIFY|DELETE] path :: part :: what changes)
- [A1] [MODIFY] cr/src/components/ContentView.tsx :: imports (useEffect, useRef, Upload icon); `ContentView` (passes `onChanged={reload}` to the form); `ContentForm` (new `onChanged` prop, renders `<PictureField>` above the error line); NEW function `PictureField` at end of file :: picture preview (saved picture from the admin image route with `?v=<file name>`, or the chosen file as a blob URL, labelled "not saved yet"), file picker (accept PNG/JPEG/WebP), Upload/Replace, Discard choice, Remove (confirm), pending state (`aria-busy`, buttons disabled, "Uploading…"/"Removing…"), server error text in `role="alert"` (`data-testid="picture-error"`). New items show "Save this item first" (`picture-save-first`). Buttons are `type="button"` (inside the item form). Picture changes refresh the list but do not close the form. Type and size are judged only by the server. No CSP change needed (admin `img-src` already has 'self' and blob:).
- [A1] [MODIFY] cr/.env.example :: after MAX_UPLOAD_MB :: added `MAX_IMAGE_MB=2`.

- [A1] [MODIFY] cr/scripts/ops/backup-lib.mjs :: new export `IMAGES_ARCHIVE` ("images.tgz"); `resolveTarget` (adds `imagesDir` = <DATA_DIR>/images); `hashTree` (new optional 3rd arg `what`, default "audio", only used in its error text); `checkAudioArchive` (new optional 2nd arg `top`, default "audio"; every check and message unchanged for audio, now also usable for "images") :: shared support for the pictures archive. Same path-escape, control-character, link and special-file checks as audio.
- [A1] [MODIFY] cr/scripts/ops/backup.mjs :: header comment, imports, new step "2b" in `backup()`, manifest, `writeSums`/chmod list, CLI summary :: always writes `images.tgz` (empty archive if there is no images folder), runs the archive checks, hashes the files from a scratch extraction of the archive itself, records `manifest.images = { archive, bytes, files:[{name,size,sha256}] }`, lists images.tgz in SHA256SUMS, mode 600, prints a "pictures:" line. NOT added: a consistency check "row points at a picture that is not in the backup" (the column only exists after migration 012, so the query would need a guard).
- [A1] [MODIFY] cr/scripts/ops/restore.mjs :: header comment, imports, `verifyBackup`, `restore()` staging (after the audio compare), swap step 7, return value, CLI note :: images.tgz is OPTIONAL in SHA256SUMS. If listed: manifest must have `images` (and the reverse, else Failure), archive checked, extracted into the stage dir, every file compared with the manifest (name, size, sha256), then `<DATA_DIR>/images` is MOVED to `images.pre-restore-<time>` and the staged folder renamed in (after the database and audio steps, so a failure earlier changes nothing). Backups made BEFORE this change (no images.tgz, no manifest.images) verify and restore as before; `<DATA_DIR>/images` is left untouched and the CLI says so. `summary` gets ", N picture files" at the END (existing text before it unchanged).
- Checked by reading, no change needed: cr/scripts/ops/db-backup-check.mjs (verifies every file listed in SHA256SUMS, so images.tgz is covered; it does not REQUIRE images.tgz) and scheduled-backup.mjs (does not enumerate files).
- Phase 2 must update: cr/scripts/ops-backup-test.mjs line ~109 ("directory holds exactly: database, audio.tgz, manifest.json, SHA256SUMS") now also contains images.tgz; add images checks (backup, restore, old-format backup restores, tampered images.tgz, link/escape entries, forged image hash). cr/docs/DEPLOY.md lines ~97-104 describe the backup contents and should mention images.tgz.
- Process note: `node --check backup-lib.mjs` (syntax parse only) was run once by mistake during step 3. Nothing else was run.

Note (not changed): cr/docker-compose.yml lists `MAX_UPLOAD_MB` by name in `environment`, so `MAX_IMAGE_MB` set in .env would NOT reach the Docker container (default 2 MB still works). Add `MAX_IMAGE_MB: ${MAX_IMAGE_MB:-2}` if the owner wants it settable. Not in the prompt, so left alone.
- [A1] [NEW] college-radio/src/app/api/image/[name]/route.ts :: GET :: step 4. Proxies `<CONTROL_ROOM_API_URL>/images/<name>` with the read key. Only generated names (32 hex + png/jpg/webp), 4 s timeout, no redirects, content type must match, 10 MB cap, `Cache-Control: public, max-age=60`. 404 if not configured or not published, 502 on other upstream failures. No CSP change (same origin). No rate limit of its own. Phase 2 tests: each of these cases, and the key never reaching the browser. Pages do not use it yet (step 5).
- [A1] [MODIFY] college-radio siteContent.ts, PodcastCard.tsx, RJCard.tsx :: `image` mapped to photo/art (`/api/image/<name>`); thumbnail on podcast cards.
- [C2] TimeFormat.tsx reduced to 12-hour Time/Slot; TimeToggle and localStorage key removed; Footer compacted; main `pb-28` reduced. Tests that use the toggle need updating.
- [C3] Website max-w-6xl -> max-w-screen-2xl, fluid side padding.
- [C5] globals.css: button press feedback (both apps); CSS-only scroll reveal and smooth scroll (website), used instead of an IntersectionObserver hook.
- NOT DONE: C3 for the Control Room; C4 audit; C5 loading.tsx skeletons, form and list pending states, player buffering, equaliser, dialog/toast/header transitions.

## Still to do (Phase 1): the NOT DONE items above of the prompt, then Phase 2.

---

# Manual-testing fixes, part 3 (16 Dec 2026): PHASE 1 IN PROGRESS. NOTHING RUN OR TESTED.

## Changes
- [B1] [MODIFY] college-radio/src/lib/requestValidation.ts :: LIMITS, new isEmail/indianMobile, validateRequest :: separate email and mobile rules, at least one required; `contact` = email, 10-digit mobile, or "email / mobile".
- [B1] [MODIFY] college-radio/src/components/RequestForm.tsx :: field list and inputs :: Email and Mobile fields with type, autocomplete, inputmode; grid order.
- [B1] [MODIFY] college-radio/scripts/control-room.e2e.mjs :: form fill :: `#contact` -> `#email`.

B1 notes: website API route unchanged (already forwards value.contact). Both CR song-request routes checked (public one re-exports the other): only cleanText(contact, 120), no change. No MX lookup added. TLD check is by shape, not the IANA list.
Phase 2 must update: logic.test.mjs (errors.contact), http.test.mjs and hostile.test.mjs (songs with empty contact are now refused; send `email` or `mobile`, not `contact`).
- [A1] [NEW] cr/migrations/{sqlite,postgres}/012_content_images.sql :: `image` column on shows, rjs, podcasts.
- [A1] [NEW] cr/src/lib/images.ts :: magic bytes, size (MAX_IMAGE_MB, default 2), pixel limit, random name, serve, delete.
- [A1] [NEW] cr/src/app/api/admin/content/[kind]/[id]/image/route.ts :: admin preview, upload/replace, remove.
- [A1] [NEW] cr/src/app/api/website/images/[name]/route.ts :: read key; published items only.
- [A1] [MODIFY] cr/src/app/api/admin/content/[kind]/[id]/route.ts :: DELETE :: deletes the picture file.
- [A1] [MODIFY] cr/src/app/api/website/content/route.ts :: added `image` field only.
A1 design: the website server will proxy pictures through its own route, so neither CSP needs widening.
A1 still to do: ContentView.tsx upload UI, backup/restore of images/, MAX_IMAGE_MB in .env.example, website proxy route, siteContent.ts and pages.
Remaining after A1: C2, C3, C4, C5, then Phase 2.

---

# Manual-testing fixes, part 2 (16 Dec 2026): PHASE 1 (MODIFY ONLY) STOPPED PARTWAY. NOTHING WAS RUN OR TESTED.
No test, build, typecheck, lint or browser was run this session. Every change below is UNVERIFIED and may not compile.

## Changes made (label: [ITEM] [NEW|MODIFY|DELETE] path :: part :: what changes)
- [A3] [MODIFY] cr/src/app/globals.css :: `.input`, `select option` :: `color-scheme: dark` on `.input`; explicit option background #242222 and text #FFF8F8, disabled option #A3A1A0. UNCONFIRMED (not reproduced on Linux Chromium). The selects in AnnouncementUploader.tsx and SchedulePanel.tsx use the same `.input` class, so they are covered; no component changed. Native selects not replaced.
- [A4] [MODIFY] cr/src/components/EmergencyView.tsx :: imports, new state and `uploadClip`, settings panel :: new fieldset "Upload a new emergency clip" (title and file). It POSTs to the existing `/api/announcements` (same validation, category "Safety"), then PATCHes `activate`, reloads the clip list and selects the new clip. It does NOT save or switch on: the administrator still presses Save clip and Switch on. All safeguards kept.
- [C1] [MODIFY] cr/src/lib/types.ts :: `TrackInfo` :: added optional `art?: string | null`.
- [C1] [MODIFY] cr/src/lib/adapters/azuracast.ts :: new `artUrl()` and `nowPlaying` :: carries `song.art`, resolved to an absolute http(s) URL against AZURACAST_BASE_URL, else null.
- [C1] [MODIFY] cr/src/lib/csp.ts :: `img-src` :: appended `stationOrigin()` (same helper as `media-src`).
- [C1] [MODIFY] cr/src/components/NowPlayingCard.tsx :: card body, imports :: 64x64 fixed box with `<img>`; music-note placeholder when there is no art or the image fails (`artFailed` state, `data-testid="np-art"`). Long titles now wrap (`min-w-0`, `break-words`).
- [C1] [MODIFY] college-radio/src/components/Artwork.tsx :: whole file :: now a client component; `onError` shows a music-note placeholder. Lead (a) in the task file was wrong for localhost: it already used a plain `<img>` for private hosts. The website CSP already allowed the AzuraCast origin.

## NOT done (no file touched)
B1 (read only: requestValidation.ts, RequestForm.tsx, the website route, and cr/src/app/api/website/song-requests/route.ts, which only does `cleanText(contact, 120)`; `public/song-requests` not yet read), A1, C2, C3, C4, C5, Phase 2 (all tests), MANUAL_TESTING.md update, and this block's final form.
UNCONFIRMED: A3 fix (cause not reproduced).
Possible compile risks to check first: `NowPlayingCard.tsx` `<img>` plus lucide `Music` with `role="img"`; `EmergencyView.tsx` `await clips.reload()`; `Artwork.tsx` now "use client" and imports `config`.

---

# Manual-testing fixes, part 1 (16 Dec 2026)
Fixed: A5 (badge removed), A2 (configured AzuraCast origin in media-src; connecting state; failure message), A4 (empty-list explanation and library link; no upload on the page yet).
Causes: A2 = CSP `media-src 'self' blob:` plus swallowed errors (reproduced in Chromium last session).
New test: `npm run test:manual-fixes:browser` (fails on the old code). No existing assertion changed.
Open: A1, A3 (not reproduced), B1, C1-C5. NOT VERIFIED: PostgreSQL, parity, website app, npm audit, Windows, Edge, Firefox, real AzuraCast.

# HANDOFF: REDESIGN SESSIONS 2 to 6 (read this block first)

UI-only redesign of `cr` and `college-radio` to the iLEAD Radio designs. Session 1's block below is out of date ("NOT done" there is done).
No page or API route, request shape, database, migration, auth, permission or environment variable name changed. Next.js 16.5.1.

## Done
- Website: all components and pages restyled; fixed long unbroken words scrolling pages sideways. New `scripts/redesign.e2e.mjs` (`test:redesign`).
- Control Room: all pages restyled (self-hosted fonts, sidebar and mobile drawer, top bar, sign-in, dialog with focus trap, toasts, card tables). New `scripts/redesign-browser.mjs` (`test:redesign:browser`, split by `REDESIGN_PART` 1 to 4).
- Demo station name is "iLEAD Radio (demo)". New `data-testid="view-only-banner"`.

## Test changes (selectors and strings)
- Session 1: `college-radio/scripts/config.test.mjs` line 15 (default e-mail).
- Session 2: two 12-hour time strings in `site.e2e.mjs`, three in `control-room.e2e.mjs`.
- Session 6: `redesign-browser.mjs` drawer loop used a role locator that cannot see a closed drawer (30 s timeout per link, then passed unchecked). Selector is now `#main-nav a[aria-current=page]`; one check ADDED per link. No assertion weakened.
- Session 6: execute permission restored on `scripts/session15-tools/run-random-mutations.sh`.

## Test state (session 6, one Linux sandbox)
Matrix ALL DONE: 68 distinct rows, 66 PASS, 2 SKIP (`cr:piper`, `cr:piper:pg`: no Piper voice), 0 FAIL. `ops-scheduled-backup` and `random-mutations` passed after installing rsync and restoring the permission. `cr` has no lint script (typecheck only); website lint passed. `npm audit`: 0 vulnerabilities in both apps.

## Open
- Owner confirmed e-mail `onair@ilead.net.in` and address "113J, Matheswartala Road, near Axis Bank, Topsia, Kolkata, West Bengal 700046".
- Next.js security release on 15 December 2026, on the 16.5.x line: upgrade before going online.

## NOT VERIFIED
Windows, Node 26, real AzuraCast, PA or venue hardware, Piper. No pixel comparison with the designs. Screenshots of the active emergency banner, priority and emergency dialogs, toasts, TTS preview, content edit form. CSP on signed-in pages in the redesign test.

---

# HANDOFF: REDESIGN SESSION 1 (read this block first; PARTIAL, website only)

Task: apply the iLEAD Radio designs (UI only). Input: college-radio-both-s40.zip. No routes, API, auth, database or env names changed. Next.js pin unchanged.

## Done
- Website: design tokens in `college-radio/tailwind.config.ts`; self-hosted fonts from `@fontsource-variable/{hubot-sans,commissioner,reddit-mono}` (CSP untouched, `font-src 'self'`); new `globals.css`, `layout.tsx`, `components/ui.tsx`, `lib/time.ts`; logo at `public/brand/ilead-radio-logo.png`; config defaults now iLEAD Radio / iLEAD College, Kolkata / radio@ilead.net.in / 113J Matheswartala Road, Topsia, Kolkata 700046 (OWNER TO CONFIRM email and address).
- One test selector changed: `college-radio/scripts/config.test.mjs` line 15 (the old default e-mail check expected the fake `yourcollege.edu`).
- Verified: website `tsc` 0, `test:config` 18/18, `check-links` ok, `next build` ok.

## NOT done
Most website components and pages still use old classes (site looks half-converted). Control Room untouched. No Playwright tests, no screenshot comparison, no matrix, no fresh-unzip run, no npm audit this session.

## NOT VERIFIED
Everything visual. See `CONTINUATION_PROMPT.md` at the zip root.

---

# HANDOFF: session 40 (read this block first)

Input zip: college-radio-both-s39-verified.zip. Pins unchanged. No migrations.

## Done
- `src/lib/adapters/announcement.ts`: every control call sends `connection: close` (2 new checks in `scripts/backend.ts`, 18 total; they fail on the old code).
- A saved preset now reaches the Trigger panel at once (`PRESETS_CHANGED` event; the library browser test now allows 3 s instead of 40 s).
- New `scripts/pages-browser.mjs` (`test:pages:browser`, in `steps.txt`): schedule, song requests, website content, users. 48 checks, exit 0.
- Flaky `test:library:browser`: checks read lists before they had re-read, and typed into a date box about to be redrawn. Now they wait for the list. Same assertions. With list reloads slowed by 900 ms: 103/103; 5 normal runs: 103/103. The one operator "expired" mark failure was never reproduced, so its cause is inferred.

## Decisions (made for the owner)
Keep session 35 defaults; emergency output stays off until rehearsed on the real PA; CDN alert 80%; PostgreSQL on the own server (Supabase dropped for now); 47 accepted as the scheduled-backup check count.

## Test state
Full matrix (63 rows) on the final app code: all PASS except 2 SKIP (Piper) and `cr:library:browser`, which failed from the test races above. Only that test script changed afterwards, and it was re-run alone. The full matrix was not run again after it.

## Open (needs people, hardware or real services)
Footer links, college details, alert recipient, maintainers, music licensing, Hindi voice check, real AzuraCast/PA/server/firewall runs. Next.js security release (15 Dec): upgrade before going online.

## NOT VERIFIED
One sandbox, simulated backends. Nothing on real equipment or a real AzuraCast.

---

# HANDOFF: session 39 (all three tasks DONE; final matrix 62 rows, 60 PASS, 2 SKIP, 0 FAIL; read this block first)

Input zip: college-radio-both-s38-verified.zip. Pins unchanged (Next.js 16.5.1, AzuraCast 0.23.7, Liquidsoap 2.4.5 from the official noble .deb: the `ocaml4.14.2` build matched SHA-256 `1e0233bf...b943`; the `ocaml5.4.0` build has a different hash and was not used; Node 22.23.5). FIRST_DEPLOY_RUNBOOK.md not edited. No migrations (11, 21 tables, parity ok). `images.dangerouslyAllowLocalIP` not touched.

## Status per task
| Task | Status |
|---|---|
| 1 Flaky emergency check | DONE: cause found in the control port's HTTP behaviour, fixed in `cr-routing.liq`, 20 of 20 runs passed (10 SQLite, 10 PostgreSQL, each 100/100, exit 0) |
| 2 Browser tests for the library tools | DONE: `test:library:browser`, 103 checks, exit 0; found and fixed one real app fault |
| 3 Server firewall section in `docs/DEPLOY.md` | DONE as documentation only; no rule was run anywhere |
| Finish (typecheck, website lint, parity, both builds, `npm audit` both apps, matrix) | DONE, see below |

## Task 1: what was found
- The failing check ("an unknown audio file is refused (404)") is a POST. Liquidsoap 2.4.5's HTTP server closes the connection after every reply without sending `Connection: close`. Node's `fetch` reuses connections; a request written onto a socket that was already closed gets `ECONNRESET`, which `raw()` in the test turned into status 0. `fetch` repeats a failed GET itself but never a POST.
- Measured with a throw-away replay script (in /tmp, NOT in the zip): about 1% of back-to-back requests failed; on one reused socket 592 of 1,500 failed; with `Connection: close` 0 of 2,100. After the fix: 0 of 1,500 and 0 of 5,250.
- The original failure was NEVER seen again after diagnostics were added (21 clean runs: the instrumented first run and the 20-run loop), so "this is the cause of those two failures" is an inference from the symptom, not an observation. The mechanism itself was reproduced and removed.
- Fix: `cr_reply` in `liquidsoap/cr-routing.liq` sets `Connection: close` on every reply (the emergency routes use it too). No safeguard was loosened.
- `scripts/emergency-test.ts`: a new `rawIs()` helper prints status, body, time and the Liquidsoap log tail on failure, and all raw-request checks use it. Three checks that held two assertions each were split into separate checks (same assertions; 96 became 98). Two new checks (header present; 400 back-to-back pooled requests all answered) make 100. Mutation check: with the old `cr_reply` both new checks FAIL (3 of 400 dropped); fix restored and compared with `cmp`.
- NOT changed: the app's own client `control()` in `src/lib/adapters/announcement.ts`. It has the same exposure until the updated `.liq` is the one Liquidsoap runs (it then honours the header). Decide whether to also send `connection: close` from the client.

## Task 2: what was found
- `scripts/library-browser.mjs` (`npm run test:library:browser`, row `cr:library:browser`): library search and category filter, expiry (set, expired mark, server refusal 409, last day not expired, clear), presets (save, change, use when sending, delete), pronunciation dictionary (spoken-text preview, generated preview, whole words, case), audit CSV (filters, operator plus action, date range, dated file name, formula-neutralised cell, export audited and not in its own file), quiet dates and event days (add, past date refused, remove), then an operator and an RJ (what they see, what the API refuses). Console errors must equal the deliberate refused calls (declared with their status codes); any CSP violation fails.
- APP FAULT FOUND AND FIXED: with at least one destination preset saved, the Announcements page crashed in the browser (`Cannot access 'z' before initialization`). In `src/components/AnnouncementPanel.tsx`, `preset` was computed from `destination` before `destination` was declared; with no presets the callback never ran, so nothing showed. Fix: the line moved below the `useState` for `destination`. Typecheck did not catch it; no API-level test could. The test fails on the old code (the page error was recorded in the runs before the fix); no separate rebuild of the old code was done.
- Test faults of mine, fixed without loosening: ambiguous sidebar links (now scoped to the Main navigation), a dropdown read before it loaded, ambiguous text and label locators, the dictionary stores words in lower case (documented in `src/lib/pronounce.ts`; the test now expects `ncc`), and one check that could never fail was deleted.
- Observation, not changed: a preset saved on the Announcements page reaches the Trigger panel only at its next 30 s poll (separate components).
- A matrix-only failure in `scripts/emergency-browser.mjs` ("after Save clip, the chosen clip title is shown") failed 3 of 3 when run alone while the matrix was loading the CPU. The check looked immediately after the toast and took `.first()` match, which can be a hidden `<option>`. It now waits up to 8 s for the `<strong>` in the "Clip:" line. Same assertion; it passed 3 of 3 afterwards and in the matrix. It had passed in session 38, so that was timing luck, not a changed behaviour. I did not run the old test against the old code to prove my changes did not cause it.

## Task 3
`docs/DEPLOY.md`: new "Server firewall" section: port table from compose files, nginx files, `liquidsoap/test.liq`, `docs/LIQUIDSOAP.md` and script sources (AzuraCast ports marked as outside the repo), `ufw` rules with placeholders (SSH allowed before `enable`, rollback, review with `ufw show added`), and the warning that Docker-published ports can bypass `ufw`, marked untested. 8097/8098 are test-harness ports only. Nothing was tried on a server.

## Tests and real exit codes
Standalone: `tsc --noEmit` 0; `test:parity` 0 (11 migrations, 21 tables); website `npm run lint` 0; `npm audit` 0 vulnerabilities in both apps (exit 0); `cr` build 0 (after the fix); website build 0.
Matrix (`BUDGET=100 STEP_TIMEOUT=300`, driver loop until ALL DONE, `/tmp/cr-matrix/results.tsv`): 62 rows. Final table: 60 PASS, 2 SKIP (`cr:piper`, `cr:piper:pg`, no Piper voice), 0 FAIL. The first pass had 59 PASS, 2 SKIP and ONE FAIL (`cr:emergency:browser`, the race above); that row alone was re-run after the test fix and passed (28 of 28). All other rows came from the first pass. PostgreSQL stopped twice during the session (sandbox); the matrix driver and the 20-run loop were restarted and resumed from their result files; no row failed because of it. Key rows: `cr:emergency` 100/100, `cr:emergency:pg` 100/100, `cr:library:browser` 103/103, `cr:routing` and `cr:routing:azuracast` PASS. Stale `liquidsoap`, `icecast` and `next start` processes: none after the run.

## NOT VERIFIED (session 39)
Everything ran in one sandbox: local Liquidsoap 2.4.5, Icecast, nginx, simulated backends. Not tried: AzuraCast 0.23.7's own Liquidsoap with the `Connection: close` change, the app client against a real control port, any `ufw` rule or Docker behaviour, a real PA. The cause of the two original failures is inferred (see Task 1). The library browser test uses the simulated backend and the demo text-to-speech engine (a tone), a Chromium only, and a clock-dependent expiry check (it reads "today" from the page).

NOT VERIFIED

---

# HANDOFF: session 38 (final matrix RUN twice; second run 59 PASS, 2 SKIP, 0 FAIL over 61 rows; read this block first)

Input zip: college-radio-both-s37-tasks7-8-done.zip. Pins unchanged (Next.js 16.5.1, AzuraCast 0.23.7, Liquidsoap 2.4.5 installed from the official noble .deb, file SHA-256 `1e0233bf...b943`, the same as sessions 36 and 37; Node 22.23.5). `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. No migrations added (11 migrations, 21 tables, parity ok). Note: the owner's prompt asked for a "session 36 block"; this is session 38 and is named that.

## Session 38 addendum: what was verified after the first delivery (owner asked to verify what could be verified)
- NEW `scripts/emergency-browser.mjs` (`npm run test:emergency:browser`, row `cr:emergency:browser`): Chromium against the production build, SIMULATED backend, a real WAV clip uploaded and activated through the page's own session. 28 checks, exit 0: page opens from the sidebar; Start/Stop/Switch on disabled when off; the API refuses while off; clip chosen, saved, switched on; the dialog refuses `emergency` and `EMERGENCY ` (trailing space); Cancel clears the word; `EMERGENCY` starts it (ACTIVE shown, Start and settings locked); Stop asks for confirmation and cancelling leaves it active; confirming returns to "Ready"; the events list shows the event as simulated, by the user; the activity log has emergency entries; no CSP violation, and the only console error is the one refused call made on purpose (409). Not mutation-checked in the UI (the server also validates the word, so the UI guard is not the only barrier: those server safeguards were mutation-checked in session 37). Production refuses `SEED_DEMO_DATA=true`, so the test makes its own clip.
- `cr-emergency.liq` is now included (switched off) in `liquidsoap/test-azuracast.liq` (placeholder `__CR_EMERGENCY__`, filled in `scripts/routing.ts`) and wraps the PA output there. `npm run test:routing:azuracast`: 18 checks, exit 0, with AzuraCast 0.23.7's runtime library fetched from GitHub. New matrix row `cr:routing:azuracast`; `matrix.sh` now skips it when Liquidsoap is missing. The emergency ROUTES were not exercised in that harness.
- The 47 versus 46 count in `test:ops-scheduled-backup`: the count is deterministic (47 in every run this session), the test has no data-dependent loop, no check fails. Two earlier notes record 47 and 46 for different states of the test; the earlier state cannot be reconstructed (no version history in the zip), so the reason for the one-check difference stays UNEXPLAINED, but it is not a failure.
- Second full matrix (61 rows): 59 PASS, 2 SKIP (Piper), 0 FAIL. In the first attempt 18 rows failed within seconds because the PostgreSQL service had stopped partway through (it was restarted; the log shows it recovered from an unclean stop, consistent with the sandbox stopping background programs); only those rows were removed and re-run, all passed. This is recorded as an environment fault, not a code fault.
- Documents updated to match: `docs/LIQUIDSOAP.md`, `docs/OPERATOR_GUIDE.md`, `docs/EMERGENCY_OUTPUT.md` (each still ends with NOT VERIFIED).
- Still impossible here (needs real things): real PA and audibility, real AzuraCast/Docker, real systemd or cron, a real CA certificate, Supabase, a real CDN or off-site target, the Hindi voice and Piper, owner decisions. The 2,000-listener load run was not repeated (it needs more than one CPU to say anything new).

## Status per task
| Task | Status |
|---|---|
| Step 0 (typecheck, website lint, parity) | DONE, all exit 0 |
| Step 0 optional: `restore.mjs` uses `mkdirp` instead of 4 recursive `mkdirSync` | DONE (`scripts/ops/restore.mjs`) |
| Closing checks (both builds, `npm audit` both apps, library, library:pg) | DONE, all exit 0 |
| Final matrix (`BUDGET=100 STEP_TIMEOUT=180`; I used STEP_TIMEOUT=300) to ALL DONE | DONE: 59 rows, 57 PASS, 2 SKIP (Piper, no voice), 0 FAIL |
| Optional: Playwright test of the Emergency page | DONE in the addendum (28 checks). Task 4 controls (other pages) not clicked |
| Optional: `cr-emergency.liq` in `test-azuracast.liq` + `test:routing:azuracast` | DONE (18 checks, exit 0, now a matrix row) |
| Optional: real footer Instagram/YouTube URLs | NOT DONE (needs the real URLs from the owners) |

## Two faults found by running what had never been run (both were in TESTS, not in the app)
1. `scripts/ops-backup-test.mjs` (`test:backup` and `:pg`) hard-coded "9 migrations" and had been failing since migrations 010/011 (2 of 50 checks, found by running it after the restore.mjs edit). The expected count is now read from the `migrations/<kind>` folder. The checks are the same two; they now compare to the real number, so a missing migration in a backup still fails. Result: 50 passed, 0 failed, sqlite and postgres.
2. `scripts/tls-test.mjs` check "TLS 1.3 is accepted" failed with OpenSSL 3.0.13 because that `s_client` prints `New, TLSv1.3, Cipher is ...` and no `Protocol :` line for TLS 1.3 (checked against a plain `openssl s_server`: TLS 1.3 was negotiated). The regex now accepts either form and still requires TLSv1.3 to be negotiated through nginx. Result: 19 of 19, exit 0.
No assertion was deleted or loosened.

## Matrix results (real exit codes, from /tmp/cr-matrix/results.tsv)
PASS (rc=0): typecheck, parity, smoke 20, backend 16, worker 24, crossproc 16, admin 22, website 98, health 6 (8 on pg), security 71, random 54, library 131, emergency 96, fuzz, routing, control-port 65, e2e 84, csp 30, web:build, proxy 24, all the same suites on PostgreSQL (smoke, backend, worker, crossproc, admin, website, health, security, random, library, emergency, fuzz, e2e, csp), ops-monitor 24, ops-watchdog 32, ops-venue-backup, ops-monitoring 101, ops-scheduled-backup 47 (expected 46: still unexplained, still passes), backup 50 and :pg 50, dbcheck 54 and :pg 55, random-mutations, web:npm-test, web:lint, web:test:schedule, web:test:config 18, web:test:http 48, web:test:hostile 69, hostile:canary 4, web:test:site 90, web:control-room sqlite 22 and pg 22, web:audit 0, cr:audit 0, cr:tls 19.
SKIPPED: cr:piper, cr:piper:pg (no Piper voice in the sandbox).
FAILED: none in the final run. The first full run had `cr:tls` FAIL (fault 2 above); the row was removed and re-run after the fix.
Also run by hand: both builds exit 0, `npm audit` 0 vulnerabilities in both apps, `test:backup` exit 0.
Stale processes: `pgrep liquidsoap` and `pgrep icecast` were empty before the run and after it.

## Not run in session 38
`test:routing:azuracast` (not a matrix row), `test:load*`, the 2,000-listener load run (session 36: 12.56% failed on one saturated CPU, still the last measurement), the Playwright test for the Emergency page, Piper.

## NOT VERIFIED (session 38)
All tests ran in one sandbox with simulated backends or local Liquidsoap, Icecast and nginx. Nothing ran on a real PA, a real AzuraCast 0.23.7, real systemd or cron, a real certificate authority, Supabase, a real CDN, or a browser clicking the Emergency page. The Hindi voice, the emergency clip wording and the owner items in `docs/NEXT_SESSION_PROMPT.md` are still open. The documents from task 8 were checked only by reading, not by running the procedures. The `test:ops-scheduled-backup` count (47 against 46) is still unexplained.

NOT VERIFIED

---

# HANDOFF: session 37 (tasks 7 and 8 DONE; the full matrix was NOT run; read this block first)

Input zip: college-radio-both-s36-task6-done.zip. Pins unchanged (Liquidsoap 2.4.5 from the official noble package, file SHA-256 `1e0233bf...b943`, the same value recorded in session 36). `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. Tasks 7 and 8 were requested this session (task 8 after the first zip was delivered). The Step 0 item (the `restore.mjs` mkdirp change) was not done.

## Status per task
| Task | Status |
|---|---|
| 7 Emergency output (separate path to the PA, off by default, force permission, typed confirmation, audited) | DONE (nothing of it existed before: only the sentence "no separate emergency output" in OPERATOR_GUIDE, now corrected) |
| 8 Documents | DONE (see "Task 8" below) |
| Final matrix | NOT RUN (a targeted regression set was run instead, see below). After task 8 only `test:proxy` was re-run (exit 0, 24/24); no code changed. |

## Task 7: what was built (all in `cr/`; full description in `docs/EMERGENCY_OUTPUT.md`)
- Liquidsoap: new `liquidsoap/cr-emergency.liq`, included after `cr-routing.liq`; `cr_emergency_wrap(pa)` puts its own queue in front of the PA source only (never web). Own switch `CR_EMERGENCY_ENABLED=1`, own token `CR_EMERGENCY_TOKEN` (16+ chars, different from the control token, header `x-cr-emergency-token`), own routes `/emergency/start|stop|status`. Off unless both set: every call answers 503. `liquidsoap/test.liq` now includes it (off unless the env is set, so `test:routing` and `test:control-port` are unchanged and still pass). NOT added to `test-azuracast.liq`.
- Migration 011 (sqlite + postgres): `emergency_settings` (one row, `enabled` 0 by default, one clip) and `emergency_events`. Parity: 11 migrations, 21 tables.
- Permissions: new `emergency:configure` (administrator). Starting and stopping use the existing forced-announcement rule (`can` role AND `can_force` grant). Forced-announcement rules were not changed.
- Routes: `GET/PUT /api/emergency` (read: `station:view`; configure: `emergency:configure`), `POST /api/emergency/start` (needs `{"confirm":"EMERGENCY"}` exactly), `POST /api/emergency/stop` (needs `{"confirmed":true}`). Logic in `src/lib/emergency.ts`. Backend interface gained an optional `emergency` control (liquidsoap only). New env `LIQUIDSOAP_EMERGENCY_TOKEN` (production start refuses it if shorter than 16 or equal to the control token). New page `/emergency` (sidebar "Emergency output") with a typed-confirmation dialog.
- The emergency clip is excluded from random announcements (candidate query and tick route). No rate limit on start, on purpose (a mistyped phrase must not lock someone out in an emergency).
- Safest defaults I chose (confirm with the owners): the clip plays once then the PA returns by itself; the clip ignores its expiry date; stopping needs the same permission as starting; configuration is blocked while an event is active; an unconfirmed stop leaves the event active and says it may still be playing.

## Task 8: documents (all documentation; code untouched except one comment)
- `docs/DEPLOY.md`: watchdog options (`--hang-after`, `--silence-after`, `--backup`, `--backup-after`, `--return-after`) and the backup player (also corrected the old "a hung player is not detected" limit); host-check, site-check, cdn-spend, scheduled-backup and the `deploy/systemd` and `deploy/cron` files (replacing the old "no script by decision" text); TLS proxy (`control-room-tls.conf`, `npm run test:tls`, why the cookie is `Secure`); PgBouncer results; load-test results; emergency output settings.
- `docs/MONITORING_DESIGN.md`: corrected (host-check and cdn-spend ARE built; cdn-spend is the export-reading option (b)).
- `docs/OPERATOR_GUIDE.md`: roles table extended; new sections "Library tools" (search, expiry, presets, dictionary, CSV, quiet dates and event days) and "Emergency output"; the two stale "decided earlier: no separate emergency output / no event-day calendar" statements corrected.
- `docs/VENUE_PA.md`: printable Mermaid cable and network diagram (rendered once with `mmdc` to check it parses; labelled not tried on real equipment), emergency output on the PA, watchdog and backup player; the "backup player not built" line corrected.
- `docs/HANDOVER.md`: emergency output and library tools hand-over sections, emergency token in the rotation table.
- Website docs: `docs/WEBSITE.md` and `college-radio/README.md` now say the AzuraCast schedule lists playlists and streamers and ignores `is_now`.
- `deploy/nginx/control-room.conf`: the `http2 on;` comment now says `listen 443 ssl http2;` (nginx 1.24). `npm run test:proxy` re-run after the edit: exit 0, 24/24. `FIRST_DEPLOY_RUNBOOK.md` not edited.
- Every changed document ends with "NOT VERIFIED". Claims were taken from the code, file headers and earlier test results; none of the documented procedures was run on real equipment. The DEPLOY text says the cron/systemd files were never run under a real cron or systemd.

## Tests and real exit codes
- `npm run test:emergency` (new, 96 checks) exit 0 on SQLite and exit 0 on PostgreSQL. Part A: real `next start` server, simulated backend. Part B: real Liquidsoap 2.4.5 + Icecast, distinct tones, Goertzel on the recorded mounts: clip on the PA only, replaces a forced announcement, web never carries it, PA returns after the clip, stop, engine switched off, token separation, engine lost. Rows `cr:emergency` and `cr:emergency:pg` added to `steps.txt`.
- Mutation check `scripts/session37-tools/mutate-emergency.sh`: six safeguards (nogrant, nophrase, nosingle, noaudit, randomexcl, tokens) each DETECTED, files restored by checksum, 0 mutation markers, rebuilt. The first run exposed two faults in MY test, both fixed: the random-exclusion check was vacuous (category not enabled, so it passed with the safeguard removed) and a stale Liquidsoap left by an interrupted run contaminated Part B of later runs (the test now checks that ports 8097 and 8099 are free). Two more test-robustness fixes (waiting for the mounts before recording) were made after a flaky PostgreSQL run; no assertion was loosened or removed.
- A bug found by the test and fixed in the route: a start request with no JSON body was refused but not audited.
- Regression after task 7 (all exit 0): typecheck, `test:parity` (11 migrations, 21 tables), `test:routing` (66 s), `test:control-port` (65 checks), `test:random` 54 and `:pg` 54, `test:security` 71, `test:library` 131 and `:pg` 131, `test:smoke` 20 and `:pg` 20, `test:backend` 16, `test:worker` 24, `test:admin` 22, `test:website` 98, `test:health` 6, `test:e2e` 84, `test:csp` 30, `test:proxy` 24/24 (its first run failed only because the website had not been built yet), website `npm run lint` 0, website build 0, `npm audit` 0 in both apps, cr build 0.
- Not run: the matrix, `test:routing:azuracast`, `test:tls`, `test:site`, and the PostgreSQL variants of security, e2e, fuzz, csp, admin, worker, website, health, crossproc, backup, dbcheck; `test:fuzz`, `test:crossproc`, `test:backup`, `test:dbcheck`, `test:piper`. No browser test clicks the new page.

## NOT VERIFIED (session 37)
Everything is the test harness: simulated backend or real Liquidsoap with local Icecast. Not tried: a real PA, real amplifier or speaker levels, whether a message is audible or clear, a real AzuraCast (the script is not in `test-azuracast.liq`), the page in a browser, whether a venue or local rules need a certified emergency system, the wording of the clip (English and Hindi), and who should hold the forced-announcement permission. The `test:ops-scheduled-backup` count (47 vs 46) is still unexplained.

NOT VERIFIED

---

# HANDOFF: session 36 (task 6 DONE; tasks 7 and 8 NOT started; read this block first)

Input zip: college-radio-both-s35-tasks4-5-done.zip (then a partial s36 zip, then this one). Pins unchanged. `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. No migrations added. Tasks 4 and 5 done earlier.

## Status per task
| Task | Status |
|---|---|
| 6a Load test, 2,000 listeners | DONE (see below and `college-radio/docs/LOADTEST.md`) |
| 6b PostgreSQL suites behind PgBouncer, session and transaction mode | DONE (10 suites each, all exit 0; Piper skipped; table in `docs/SUPABASE_NOTES.md`) |
| 6c Liquidsoap 2.4.5 | DONE: official noble package installed; `test:routing` exit 0, `test:routing:azuracast` exit 0, `test:control-port` exit 0 (65 checks); see `docs/LIQUIDSOAP.md` |
| 6d nginx TLS, self-signed certificate, secure-cookie sign-in | DONE: new `deploy/nginx/control-room-tls.conf`, new `scripts/tls-test.mjs` (`npm run test:tls`, row `cr:tls` in `steps.txt`), 19 checks passed, exit 0 |
| 7 Emergency output | NOT DONE (Liquidsoap is now available, so it can be built next) |
| 8 Documents | NOT DONE (only LOADTEST.md, SUPABASE_NOTES.md, LIQUIDSOAP.md additions) |

## 6a: results
1 CPU, 4 GB; generator, nginx, website, ffmpeg and mock AzuraCast on one machine. 300: 0 failed. 1,000: 0 failed, generator flagged saturated. 2,000 full mix (run once): 3,865 of 30,762 failed (12.56%, all now-playing 5 s timeouts), generator lag mean 445 ms / max 2,063 ms: the generator and shared CPU were the limit, not a clean website measurement, exit 1. 2,000 HLS only: 59,170 requests, 0 failed, 315 Mbit/s, exit 0. 2,000 now-playing only: 7,727 requests, 0 failed, p95 936 ms, exit 0. `scripts/loadtest-local.mjs` gained `--extra`.

## 6d: what the TLS test shows (and a correction while writing it)
Session cookie is `Secure; HttpOnly; SameSite=Lax` because `secure: config.isProd` (`src/lib/adapters/authentication.ts`). Over HTTPS through nginx sign-in works and an authenticated call answers 200; without the cookie 401; logout ends the session; foreign Origin 403; TRACE 405; HSTS sent; TLS 1.1 refused, 1.2 and 1.3 accepted; HTTP redirects 301 to HTTPS; the self-signed certificate is refused by curl unless trusted. Over plain HTTP the Secure cookie does not stick (checked with a non-local host name: curl and browsers treat 127.0.0.1 and localhost as trusted and DO send Secure cookies there, so my first version of that check was wrong and was fixed; test change explained here, nothing weakened). NOTE: the comment at the end of `deploy/nginx/control-room.conf` says `http2 on;`, which nginx 1.24 does not know (it is for 1.25.1+); the new TLS file uses `listen 443 ssl http2;`. That old comment was NOT edited (proxy-test splits the file at its text); fix it in task 8 and re-run `test:proxy`.

## Not run in session 36
typecheck, lint, parity (except through PgBouncer), both builds, audit, `test:site`, the matrix, and PostgreSQL variants of security, e2e, fuzz, csp, dbcheck, backup. The TLS test was not mutation-checked (no rebuild with the Secure flag removed). A background shell chain was killed twice when its tool call returned; real exit codes above come from foreground runs or `nohup` runs. The `.next-load` build directory is excluded from the zip.

## NOT VERIFIED (session 36)
Everything is local: sandbox nginx, self-signed certificate, curl (not a browser), a single CPU for the load test, mock AzuraCast, local PgBouncer 1.22.0 (not Supabase), Liquidsoap tests through the test harness only (no real AzuraCast, no real PA).

NOT VERIFIED

---


# HANDOFF: session 35b (housekeeping, no code changed)
Tasks 4 and 5 confirmed complete against the code and removed from `docs/NEXT_SESSION_PROMPT.md` (remaining: 6, 7, 8). Re-checked in the sandbox (Node 22.23.5): cr typecheck 0, website lint 0, `test:config` 18 passed exit 0, cr build 0, `test:library` 131 passed exit 0. Not re-run: PostgreSQL suites, `test:site`, the matrix.

NOT VERIFIED

---

# HANDOFF: session 35 (PARTIAL: Step 0, task 4 and task 5 verification DONE; tasks 6, 7, 8 NOT started; stopped at the owner's request; read this block first)

Input zip: college-radio-both-s34-partial.zip. Pins unchanged. `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. Migration 010 added (parity: 10 migrations, 19 tables).

## Status per task
| Task | Status |
|---|---|
| Step 0 | DONE (cr typecheck 0, website lint 0, parity 0 after PostgreSQL was started) |
| 4 Control Room features | DONE (all six items, see below) |
| 5 Website configuration | DONE in session 34; re-verified only: `test:config` 18 passed exit 0, website lint 0, build 0. Footer Instagram/YouTube links are still generic (owner values needed) |
| 6 Load, PgBouncer, Liquidsoap, TLS | NOT DONE (not started) |
| 7 Emergency output | NOT DONE (Liquidsoap not installed; not started) |
| 8 Documents | NOT DONE except `docs/LIBRARY_TOOLS.md` (new) and a section in `docs/RANDOM_ANNOUNCEMENTS.md` for task 4 |

## Task 4: what was built (all in `cr/`)
Nothing from task 4 existed before (checked against the code first). Migration `010_library_presets_pronunciation_dates` (sqlite + postgres): `announcements.expires_on`, tables `destination_presets`, `pronunciations`, `random_quiet_dates`, `random_event_days`. Full description: `docs/LIBRARY_TOOLS.md`.
- Library search and filter: `GET /api/announcements?q=&category=&status=` (case-insensitive literal search in title and description; `LOWER() LIKE ... ESCAPE` so it behaves the same on SQLite and PostgreSQL), UI on the library page.
- Expiry: `expires_on` = last valid day (inclusive) in the random-announcement time zone (default Asia/Kolkata). Manual trigger refused 409 and audited (`trigger`/`denied`); scheduled entry refused at creation if after the last day, skipped with audit line (`scheduled_trigger`/`expired`) when due; random never chooses an expired clip and says how many were skipped. Set via `PATCH /api/announcements/:id {action:"expiry"}`, on upload, or on TTS approval.
- Destination presets: `/api/presets` (+`/:id`), permission `presets:manage` (admin), read with `library:view`. `presetId` accepted by `POST /api/queue` and `POST /api/schedule`; server uses its own copy, a disagreeing `destination` is 400. Presets hold no priority; forced rules untouched.
- Pronunciation dictionary: `src/lib/pronounce.ts` (whole word, case-insensitive, Unicode, one pass, no chaining), `/api/tts/pronunciations` (+`/:id`, `/preview`), permission `pronunciation:manage` (admin). Applied before synthesis in `POST /api/tts`; preview endpoint changes and logs nothing; per-preview switch `usePronunciations:false`.
- Audit CSV: `GET /api/logs/export`, same `logs:view` permission and filters as the list (shared `src/lib/logfilter.ts`), 6/min per user, newest 20,000 rows, UTF-8 BOM, every cell quoted and formula-neutralised (`src/lib/csv.ts`), export itself audited (`log_export`). The log route was refactored to use the shared filter parser; behaviour unchanged (existing tests pass).
- Quiet dates and event days: `/api/random/dates` (`random:view` / `random:manage`), tags `SAFEGUARD:quietdate`, `SAFEGUARD:expiry`, `SAFEGUARD:eventday` in `src/lib/random.ts`. Quiet beats event. Event day = only listed clips, which must still be ticked, in an enabled category and unexpired; if none qualifies nothing plays (no fallback). Dates cannot be in the past.
- Safest defaults chosen (confirm with the owner): presets hold destination only; event-day clips do not bypass the random tick or category rules; an event day with no eligible clip plays nothing; an expired clip stays listed in the library (marked) but is not offered for triggering.
- Test changes: none to existing tests. No test weakened or deleted. New: `scripts/library-test.ts` (`npm run test:library`, `test:library:pg`, 131 checks each; rows `cr:library`, `cr:library:pg` in `steps.txt`), `scripts/session35-tools/mutate-library.sh`.

## Results (real exit codes)
- `test:library` sqlite 131 passed, 0 failed, exit 0; `test:library:pg` 131 passed, 0 failed, exit 0. (First run 130/1: my own test read the byte-order mark through `fetch().text()`, which strips it; the test now reads raw bytes. Not a code bug.)
- `mutate-library.sh`: quietdate, expiry, eventday each DETECTED, file restored (sha256 matches), 0 mutation markers left. (`run-random-mutations.sh` was not re-run; its tag list is unchanged and `test:random` is unchanged.)
- Regression after task 4, all exit 0: `test:random` 54, `test:random:pg` 54, `test:smoke` 20, `test:smoke:pg` 20, `test:backend` 16, `test:backend:pg` 16, `test:worker` 24, `test:worker:pg` 24, `test:website` 98, `test:website:pg` 98, `test:health` 6, `test:security` 71, `test:admin` 22, `test:fuzz` (exit 0, prints a different format), `test:crossproc` 16, `test:e2e` 84, `test:csp` 30; website `test:control-room` 22 two-app checks exit 0.
- cr typecheck 0, website `npm run lint` 0, `test:parity` 0, cr build 0, website build 0, `npm audit` 0 vulnerabilities in both apps.

## NOT RUN this session
`test:site` (website e2e, unchanged since session 34), the PostgreSQL variants of security/e2e/admin/fuzz/crossproc/csp, the matrix (`session14-tools/matrix.sh`), tasks 6, 7, 8 and their tests, `run-random-mutations.sh`. `scripts/ops/restore.mjs` still uses 4 recursive `mkdirSync` calls (hang risk on Node 22.23 for bad paths), not changed. The `test:ops-scheduled-backup` count (47 vs expected 46) is still not explained.

## NOT VERIFIED (session 35)
Everything in tasks 6, 7, 8. Task 4 only against the simulated backend, the demo TTS engine and local databases: no real AzuraCast, Liquidsoap, Piper voice or Hindi speech was involved, so whether the dictionary entries sound right is untested. The CSV neutralisation was checked by reading the file, not by opening it in Excel, LibreOffice or Google Sheets. The new pages were built and exercised through the API test and the existing e2e, but no new browser test clicks the new controls (search box, expiry date input, presets, dictionary, CSV link, random dates). Time-zone behaviour was tested with Asia/Kolkata and UTC only.

NOT VERIFIED

---

# HANDOFF: session 34 (PARTIAL: Step 0 and task 5 DONE, one real bug fixed; tasks 4, 6, 7, 8 NOT started; stopped at the owner's request; read this block first)

Input zip: college-radio-both-s33-partial.zip. Pins unchanged. `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. No migrations added (parity unchanged: 9 migrations).

## Status per task
| Task | Status |
|---|---|
| Step 0 | DONE (see results; all re-run after the fix except audit and parity) |
| 4 Control Room features | NOT DONE (not started) |
| 5 Website configuration | DONE (see below) |
| 6 Load, PgBouncer, Liquidsoap, TLS | NOT DONE |
| 7 Emergency output | NOT DONE (Liquidsoap not installed) |
| 8 Documents | NOT DONE |

## Step 0 results (real exit codes)
Run BEFORE the code fix below: cr typecheck 0; website `npm run lint` 0; `test:parity` 0 ("schema parity ok: 9 migrations, 15 tables"); cr build 0; website build 0; `npm audit` 0 vulnerabilities in both; `test:ops-monitoring` 101 passed, 0 failed, exit 0.
`test:ops-scheduled-backup`: first two runs did NOT finish (exit 124, killed by my 250 s and 290 s limits, stalled after check 17). After the fix below: 47 passed, 0 failed, exit 0, 25 s; one check skipped (read-only destination, running as root). The handoff expected 46; this run shows 47 (the rclone-not-installed check ran). Not investigated why the count differs.
`test:backup` (sqlite, not asked for, run because the fix touches backup.mjs): 50 passed, 0 failed, exit 0.

## Real bug found and fixed (task 3 code)
On Node 22.23.5 `fs.mkdirSync(path, {recursive:true})` under `/proc` never returns (process spins at full CPU). `scheduled-backup.mjs` used it for the copy destination and `--out`, so a destination that cannot be created would have HUNG the nightly job instead of alerting. Fix: new `mkdirp()` in `scripts/ops/backup-lib.mjs` (one component at a time, depth cap 64, fails fast with ENOENT/ENOTDIR); used in `scheduled-backup.mjs` (2 places) and `backup.mjs` (1 place). `restore.mjs` still uses recursive mkdirSync (4 places): not changed, same risk class only if pointed at a bad path.
Test changes: none. No test weakened or deleted.

## Task 5: website configuration (done, in `college-radio/`)
- `src/lib/config.ts`: new `readIdentity(env)` (trim, control characters and whitespace collapsed, length caps, bad e-mail ignored) and `IDENTITY_DEFAULTS` (placeholders). `config` gains `collegeName`, `contactEmail`, `address`, `aboutWho`, `heroText`, `about`, `placeholders`. New variables `NEXT_PUBLIC_STATION_NAME`, `_COLLEGE_NAME`, `_CONTACT_EMAIL`, `_STATION_ADDRESS`, `_TAGLINE`, `_ABOUT_TEXT`, documented in `.env.example`.
- Components changed to read config: Footer, Hero, About page, `opengraph-image.tsx`, MiniPlayer (its "Campus FM live" fallback). Defaults render exactly as before.
- New test `scripts/config.test.mjs` (`npm run test:config`, row `web:test:config` in `steps.txt`): 18 passed, 0 failed, exit 0. `--list` prints placeholders still in use.
- Checked: website lint 0, `npm test` 0, build 0 with defaults and with all values set (the About page, home page, title and social image showed the set values and no placeholder text), `test:site` 90 passed exit 0 (170 s). No existing test changed.
- Safest defaults chosen: placeholders kept as the old placeholder text (no invented real values); only the "Who we are" paragraph is env-driven, Vision/Mission/Get involved stay generic text inside `config.ts`; footer Instagram/YouTube links left generic (not part of the task, owner should set real URLs).
- NOT VERIFIED: on a real deployment; `npm audit` and `test:parity` not re-run after task 5 (no dependency or migration changed).

## Re-run after the mkdirp fix (real exit codes)
cr typecheck 0; website `npm run lint` 0; `test:ops-watchdog` 32 passed, 0 failed, exit 0; `test:ops-venue-backup` 46 passed, 0 failed, exit 0 (88 s); `test:schedule` 21 checks, exit 0; cr build 0; website build 0. `npm audit` and `test:parity` were not repeated (no dependency, migration or TypeScript file changed after the first run).
(A first attempt to run these in the background failed because of a shell directory error; those results were discarded and the checks were rerun in the foreground.)

## NOT RUN this session
Any PostgreSQL suite, `test:site`, the matrix, `test:ops-monitoring` after the fix (it does not use the changed files).

## NOT VERIFIED (session 34)
Everything in tasks 4, 6, 7, 8. Task 5 only locally. PostgreSQL suites, site e2e and the matrix. Task 3 only against local files, a local HTTP server, local rsync, a fake /proc and a fake rclone.

NOT VERIFIED

---

# HANDOFF: session 33 (PARTIAL: Step 0 and task 3 done; tasks 4 to 8 NOT started; stopped at the owner's request; read this block first)

Input zip: college-radio-both-s32-partial.zip. Pins unchanged. `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. No migrations added (parity unchanged: 9 migrations).

## Status per task
| Task | Status |
|---|---|
| Step 0 | DONE. cr typecheck 0, website `npm run lint` (tsc) 0 (the website has no `typecheck` script), parity 0 ("schema parity ok"), both builds 0, `test:ops-watchdog` 32/32 exit 0, `test:ops-venue-backup` 46/46 exit 0, `test:schedule` 21 exit 0 |
| 3 Backups and monitoring | DONE (code, tests, schedule files). Docs for it NOT updated (task 8) |
| 4 Control Room features | NOT DONE |
| 5 Website configuration | NOT DONE |
| 6 Load, PgBouncer, Liquidsoap, TLS | NOT DONE |
| 7 Emergency output | NOT DONE (Liquidsoap not installed) |
| 8 Documents | NOT DONE |

## Task 3: what was built (all in `cr/`)
- `scripts/ops/ops-common.mjs`: shared exit codes (0 OK, 1 breached, 2 usage, 3 could not measure), option parser, `emit` (prints, then `sendWebhook` from stream-monitor; `CR_MONITOR_WEBHOOK`; a failed webhook never changes the exit code).
- `scripts/ops/host-check.mjs`: load per CPU, MemAvailable %, disk free % (statfs), interface up and error/drop ratio, listening TCP ports (tcp and tcp6). `--root DIR` reads `DIR/proc` and `DIR/sys` (fake root for tests).
- `scripts/ops/site-check.mjs`: `--url NAME=URL` (repeatable), `--urls-file`, `--contains NAME=TEXT`, `--expect-status`, `--timeout`, `--slow-ms`, `--retries`. A refused connection or timeout is exit 1 (a visitor sees it as down); exit 3 only when the check cannot run (unreadable urls file).
- `scripts/ops/cdn-spend.mjs`: CSV (comma or semicolon, decimal comma) or JSON export vs `--budget`; `--alert-pct` default 80 (so "breached" starts at 80% of budget, a choice to confirm); current-month stale export gives exit 3 (`--max-stale-days`, default 3).
- `scripts/ops/scheduled-backup.mjs`: backup.mjs, then re-check (db-backup-check logic), then copy by `rsync -a` (plain directory or ssh target) or `rclone copy` + `rclone check`, then a checksum comparison, then retention (`--keep`, `--dest-keep` for plain directories only). A plain-directory copy appears under its final name only after it passed the checks; a failed copy removes its `.partial`. A failed backup, check or copy skips retention and alerts (exit 1). rsync/rclone missing or another run still going: exit 3 and alert. Lock file in `--out`.
- `deploy/systemd/cr-{backup,db-check,host-check,site-check,cdn-spend,stream-monitor}.{service,timer}` and `deploy/cron/cr-ops`. Placeholders marked (`/opt/cr`, `/srv/cr-backups`, `/mnt/offsite`, `*.example.invalid`, user `cr`, `eth0`); no invented real values.
- npm scripts: `scheduled-backup`, `host-check`, `site-check`, `cdn-spend`, `test:ops-monitoring`, `test:ops-scheduled-backup`. Rows added to `scripts/session14-tools/steps.txt` (`cr:ops-monitoring`, `cr:ops-scheduled-backup`).

## Results (real exit codes)
- `test:ops-monitoring`: 101 passed, 0 failed, exit 0 (first run 98/2: a wrong expected number in my own new test (0.13 instead of 0.1) and a fake-root case where tcp6 still existed; both were mistakes in the new test, fixed; no existing test touched).
- `test:ops-scheduled-backup`: 46 passed, 0 failed, exit 0 (first run 43/3: a real bug, a failed copy left a `.partial` directory, fixed in the code; two test mistakes fixed). The read-only destination check was SKIPPED (the sandbox runs as root). The rclone checks used a FAKE rclone script; the "rclone not installed" check ran because none is installed here.
- Test changes: none to existing tests. No test weakened or deleted.

## NOT RUN after the task 3 changes
Typecheck, parity, both builds, `npm audit`, the matrix, any PostgreSQL suite, `test:site`. The new files were not typechecked (they are plain .mjs; no TypeScript file changed, `package.json` and `steps.txt` were edited). Run all of these first next session.

## Known gaps in task 3
- `docs/MONITORING_DESIGN.md`, `docs/DEPLOY.md` still say host-check and cdn-spend are "not built": update in task 8.
- ssh (rsync over ssh) was never run; only a local directory and fake rclone. Real rclone, real off-site store, real systemd, real cron, real CDN export: never tried. `systemd-analyze calendar` was in the test but its result was not printed separately.
- Thresholds (80% budget alert, 15% disk, 10% memory, load 2 per CPU) are untuned guesses.

## NOT VERIFIED (session 33)
Everything in tasks 4 to 8 (not built). Task 3 only against local files, a local HTTP server, local rsync, a fake /proc and a fake rclone. Builds, audit and matrix after the changes.

NOT VERIFIED

---

# HANDOFF: session 32 (PARTIAL: Step 0 and task 1 done; tasks 3 to 8 NOT started; read this block first)

Stopped at the owner's request before task 3 was built. Input zip: college-radio-both-s31-partial.zip. Pins unchanged. `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. No migrations added.

## Status per task
| Task | Status |
|---|---|
| Step 0.1 watchdog tests | DONE. `test:ops-watchdog` 32/32 exit 0. `test:ops-venue-backup` 46/46 exit 0 (first run 45 pass, 1 fail, see test change) |
| Step 0.2 / task 1 schedule | DONE against the real 0.23.7 source (fetched with curl from raw.githubusercontent.com, which the sandbox allows) |
| Step 0.3 typecheck, parity, builds | PARTIAL: typecheck 0 in both apps, parity ok (9 migrations, 15 tables). Both builds passed at the START of the session (before any change); NOT re-run after the changes |
| 3 Backups and monitoring | NOT DONE (only read `stream-monitor.mjs`, `backup.mjs`, `docs/MONITORING_DESIGN.md`) |
| 4 Control Room features | NOT DONE |
| 5 Website configuration | NOT DONE |
| 6 Load, PgBouncer, Liquidsoap, TLS | NOT DONE |
| 7 Emergency output | NOT DONE (Liquidsoap not installed; task says do not build then) |
| 8 Documents | NOT DONE |

## Task 1 findings (from ScheduleAction.php, Entity/Api/StationSchedule.php, ScheduleApiGenerator.php, HasScheduleDisplay.php, AcceptsDateRange.php, DateRange.php at tag 0.23.7)
- Reply is a plain array of {id, type playlist|streamer, name, title, description, start_timestamp, start (ISO 8601 with offset), end_timestamp, end, is_now}. The field names the parser already read were right.
- `id` is the schedule RULE id and repeats on every day: not used. `description` is only a translated label ("Playlist: X"): **now not shown** (parser sets ""). Parser change in `college-radio/src/lib/azuracastSchedule.ts` (comment block rewritten, one line changed).
- `start`/`end` parsed in the station time zone; date-only `end` = end of that day; entries that OVERLAP the range are returned.
- With `start` AzuraCast caches the reply 600 s and builds `is_now` at that time, so `is_now` can be 10 minutes old. **Decision: `is_now` is not used**; current/next stay computed from the weekly slots in the browser.
- Without `start` the endpoint returns only the next `rows` (default 5): not used.
- Limits: entries are playlists and streamers, not always shows; a one-off dated event shows as a weekly slot.
- `scripts/schedule.test.mjs`: mock rebuilt to the real shape (ISO with +05:30, repeating rule id, "Playlist: X" description); 5 new checks; no old check removed. `npm run test:schedule`: 21 checks, exit 0.
- `scripts/site.e2e.mjs`: new schedule mock (port base+7) and instance (base+15); new checks that `/schedule` and the home page (browser, `onair-source`) show the label for AzuraCast, stale AzuraCast, Control Room and sample; `SCHEDULE_` added to the env clean-up. `npm run test:site` (PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright): **90 passed, exit 0** (was 78).

## Test change (explained)
`scripts/ops-venue-backup-test.mjs`, scenario D "the hung main player is gone": the process finder matched the WATCHDOG's own command line (it contains the player command), so it always saw one process. It now requires the command to START with `node <hang-player path> <marker>`. Stricter, not looser; checked with a positive control that it still finds a real hung player. No watchdog code change was needed.

## Results (real exit codes)
test:ops-watchdog 0 (32/32); test:ops-venue-backup 0 (46/46); test:schedule 0 (21); test:site 0 (90); cr `tsc` 0; website `tsc` 0; parity printed "schema parity ok" (the exit code was not captured separately).
Setup that worked: apt packages nginx icecast2 ffmpeg pgbouncer rsync postgresql-16; `pg_ctlcluster 16 main start`; role cr/crtest; `npm ci` in both. Playwright is at /opt/npm-tools/node_modules/playwright.

## NOT RUN this session
Website build after the changes, `npm audit`, the matrix, any PostgreSQL suite, lint. `steps.txt` unchanged (`web:test:schedule` and `cr:ops-venue-backup` were already there; check that the site e2e row exists).

## NOT VERIFIED (session 32)
The schedule against a real AzuraCast (only a mock that follows the source). The watchdog on a real venue machine or sound device. Everything in tasks 3 to 8. Builds, audit and matrix after these changes.

---

# HANDOFF: session 31 (PARTIAL: tasks 1 and 2 built, task 2 test NOT re-run after a fix; tasks 3 to 8 NOT started; read this block first)

Stopped at the owner's request before the matrix or any final check. Input zip: college-radio-both-s30-next16.zip. Pins unchanged (Next 16.5.1, AzuraCast 0.23.7, Liquidsoap 2.4.5, Node 22.13+). `images.dangerouslyAllowLocalIP` not touched. FIRST_DEPLOY_RUNBOOK.md not edited. No migrations added.

## Status per task
| Task | Status |
|---|---|
| 1 Single programme schedule | PARTIAL. Built and tested against a mock, but the mock is NOT built from the AzuraCast 0.23.7 source (see below). |
| 2 Venue backup and watchdog | PARTIAL. Code written; last full test run 39 pass / 7 fail; the hang-detection method was then changed and the test was NOT re-run. |
| 3 Backups and monitoring | NOT DONE |
| 4 Control Room features | NOT DONE |
| 5 Website configuration | NOT DONE |
| 6 Testing and verification (load, PgBouncer, Liquidsoap, TLS) | NOT DONE (nginx, icecast2, ffmpeg, pgbouncer, rsync installed in the sandbox only) |
| 7 Emergency output | NOT DONE (Liquidsoap not available; the task says do not build it then) |
| 8 Documents | NOT DONE |

## Task 1: what exists
- `college-radio/src/lib/azuracastSchedule.ts`: parser `parseSchedule`, server cache `getAzuraCastSchedule` (default 300 s cache, 86400 s stale, one refresh at a time, 10 s back-off after failure, redirects refused, 2 MB limit). Asks `GET {base}/api/station/{station}/schedule?start=YYYY-MM-DD&end=YYYY-MM-DD` for the next 7 days.
- `college-radio/src/lib/scheduleSource.ts`: AzuraCast when configured and answering (or stale), else Control Room content, else sample. Returns the source name.
- `/schedule` page and the home page's ON AIR / Up next use it and print the source (`data-testid="schedule-source"` and `"onair-source"`). Slots that come from AzuraCast do not link to `/shows/...` (ids start with `az-`).
- `.env.example`: `SCHEDULE_CACHE_SECONDS`, `SCHEDULE_STALE_SECONDS`. Test `npm run test:schedule` (16 checks, exit 0, run once). Added to `steps.txt` (`web:test:schedule`). Website `tsc --noEmit` 0 after the change; the website BUILD was not re-run.
- **The response shape was NOT read from the 0.23.7 source.** GitHub raw and blob pages were off the fetch allowlist or rate-limited; the docs site only serves a JavaScript Swagger page. What was confirmed from search results: the route `/api/station/{id}/schedule`, query parameters `start` and `end` (YYYY-MM-DD, said by a maintainer), `now` and `rows`, and a field called `is_now`. The field names `start_timestamp`, `end_timestamp`, `title`, `name`, `description`, `type` come from memory and are read defensively. First job next session: read `ScheduleAction.php` and `Entity/Api/StationSchedule.php` at tag 0.23.7 (give the fetch tool the URL from the owner, or ask for the file) and correct the parser and the mock. The parser also does not read `is_now`; it recomputes current/next from the weekly slots.

## Task 2: what exists
- `cr/scripts/ops/backup-player.mjs` (new): loops a folder of audio with no network; `--player` (or env `CR_BACKUP_PLAYER`), `--shuffle`, `--ext`; re-reads the folder each pass; empty folder is polled every 5 s. `npm run backup-player`.
- `cr/scripts/ops/venue-watchdog.mjs` (extended): `--hang-after` (default 30, 0 off), `--silence-after` (default 20, 0 off), `--backup "<cmd>"`, `--backup-after` (default 60), `--return-after` (default 30). New webhook statuses `BACKUP_START` and `BACKUP_STOP`. After switching back, the backup cannot restart for `--backup-after` seconds. SIGTERM stops the backup player too.
- Hang detection was first built on `/proc/<pid>/io rchar`: **wrong** (sockets use recv(), which rchar does not count; found by experiment). It now uses context switches of all threads plus CPU ticks from `/proc/<pid>` (measured here: live ffmpeg about 150 switches/s, idle process 0, SIGSTOPped process 0). Limits: a busy-looping hung player, or one with its own timers, looks alive; children are not counted; Linux only.
- Test `cr/scripts/ops-venue-backup-test.mjs` (`npm run test:ops-venue-backup`, in `steps.txt` as `cr:ops-venue-backup`): scenarios A backup player, B option errors, C SIGSTOP player, D player that never works then backup, E silent stream with backup and return. **Run history: one run with the rchar method = 39 passed, 7 failed (frozen-player, hung-from-start and silent-stream checks failed because of the rchar problem and two mistakes in the test, below). After that the detection method and the test were changed and the test was NOT re-run.** Expect it may still need fixes, mostly timing.
- Test changes (not loosened checks, my own mistakes): the `at()` regex helper did not group alternatives; "frozen player detected" no longer requires 3.5 s after the SIGSTOP (detection counts from the last activity), it now requires "no activity for 4 to 9 s"; the hung-player process finder matched the watchdog's own command line and now matches `hang-player.mjs <marker>` on comm `node`.
- `npm run test:ops-watchdog` (the older 32-check test) was NOT re-run after the watchdog change. It must be, first: the new default `--silence-after 20` and `--hang-after 30` add a stream sampler and a hang check to every run.

## Not run at all this session
`cr` typecheck, parity, `npm run build` in both apps after the changes, `npm audit`, the full matrix, any PostgreSQL suite. Sandbox setup that worked: apt packages nginx, icecast2, ffmpeg, pgbouncer, postgresql-16, rsync; `pg_ctlcluster 16 main start`; role `cr` / `crtest`; `npm ci` in both; both builds passed before any change.

## NOT VERIFIED (session 31)
The AzuraCast schedule response shape (see above) and that the pages show the AzuraCast source against a real AzuraCast (the page wiring was not run in a browser or in the e2e). The watchdog hang, silence and backup behaviour after the method change. Playing through a real sound device. Everything in tasks 3 to 8. Parity, builds, audit and the matrix after these changes.

---

# HANDOFF: session 30 (Next 16.5.1: all matrix rows PASS; patched release NOT out; read this block first)

Owner decision (unchanged): latest stable Next.js, never canary, beta or rc. Other pins unchanged: AzuraCast 0.23.7, Liquidsoap 2.4.5, bundled Icecast, Node 22.13+. Input zip: college-radio-both-s29-next16.zip.

## Versions
Next 16.5.1 in both apps (npm `latest` on 10 December 2026; published 7 December). react/react-dom ^19.3.1. Node 22.23.5 in the sandbox. **The 15 December 2026 security release is announced (nextjs.org/blog/upcoming-nextjs-security-release-december-2026: eight high, one medium, one low; patch on the 16.5.x line) but NOT published**: npm has no version after 16.5.1 except 16.6.0-canary builds (not used). Both apps are therefore NOT on the patched release. On or after 15 December: `npm install next@<patched 16.5.x> @next/env@<same>` in both apps (check `overrides` in package.json), rebuild, rerun the matrix.

## Changed
1. **website `src/proxy.ts`: public-file guard (task 2).** Cause found: an app-only Next 16 build has no pages-router `/_error`; when the static-file server reports 405 or 416 the framework logs "missing required error components" (only visible with a debug line) and answers a plain 500. No framework option or fix exists in 16.5.1. A `pages/_error` + `_app` + `_document` workaround builds only with `next build --webpack` (then 405/416 work, OPTIONS gives 400) and fails on Turbopack (empty pages manifest, "Cannot find module for page: /_document"); not adopted. Fix adopted: for a request that names an EXISTING file in `public/` and is not GET/HEAD, answer 405 with `Allow: GET, HEAD`; with a `Range` header (and no `If-Range`) answer 416 with `Content-Range: bytes */size` when the framework's own rule (range-parser, combine) would leave no usable range. Everything else passes through unchanged; any exception passes through. Checked by hand: bad ranges (`bytes=9999999999-`, `abc`, `5-2`, HEAD) 416; `0-10` and `-5` 206; `items=1-2` and plain GET 200; POST, PUT, PATCH, DELETE, OPTIONS 405; POST to a page, a missing file and a traversal path unchanged (200, 404, 404).
2. **website `scripts/hostile.test.mjs` (tasks 3 and 4; test setup only, no check removed or loosened).**
   - Canary: the copy now gets its own `node_modules` (hard links, fallback full copy) instead of a symlink, because Turbopack rejects a symlink pointing outside the project. NEW check that the copy has it. The canary build now runs under Turbopack: 4 of 4 pass (client bundle and prerendered output contain neither canary value).
   - Image checks: Next 16 refuses local IPs, and the mock AzuraCast is 127.0.0.1. The hostile and control image requests now run against a TEST-ONLY COPY (own `.next`, `public`, hard-linked `node_modules`, `next.config.mjs` with `dangerouslyAllowLocalIP: true` added; the test fails if the anchor text is missing). In that copy the control image is served (200) and the old refusal checks still hold (so they now prove the `remotePatterns` check, not the IP block). NEW checks: the real `next.config.mjs` does not contain `dangerouslyAllowLocalIP`; the REAL production config, run beside it, answers 400 for the control image and for the redirect URL and never contacts the mock servers. **Production config is unchanged: local-IP image fetching is NOT allowed.** The old "KNOWN ISSUE: followed a redirect" line was reworded to a NOTE about the test copy.
   - Redirects (read in `next/dist/server/image-optimizer.js`, not proved against a public host): up to 3 redirects are followed (`images.maximumRedirects`) and the private-address rule is applied on every hop, so a redirect to a local address is refused in production; the redirect target is NOT checked against `remotePatterns`, so a hostile configured host could send the optimizer to another public host. Not changed (AzuraCast art can legitimately redirect; `maximumRedirects: 0` would stop it and may break art). Documented in college-radio/README.md.
3. **`badPath()` kept in both proxies (task 5).** With it removed (experiment, restored): website `/shows/%`, `/shows/%ZZ`, `/podcasts/%E0%A4%A`, `/rjs/%`, `/shows/%C0%AE` = 500; Control Room `/api/users/%`, `/api/users/%ZZ`, `/api/queue/%E0%A4%A`, `/api/requests/%` (with a dummy session cookie) = 500. Only the comments changed.
4. college-radio/README.md: `middleware.ts` corrected to `proxy.ts`; the three known-limit bullets above; NOT VERIFIED section.
5. `next-env.d.ts` of the website restored to the input version after the e2e test build changed it (it points at `.next-e2e`); not part of the zip changes.

## Test results (real exit codes)
typecheck 0; parity 0 (9 migrations, 15 tables); `npm run build` in both apps 0; website `npm run lint` 0; both `npm audit` 0 vulnerabilities. Full matrix `BUDGET=100 STEP_TIMEOUT=180 bash scripts/session14-tools/matrix.sh`, 6 passes until ALL DONE, started from an empty results folder: **49 rows = 45 PASS, 0 FAIL, 4 SKIP** (session 29: 43 / 2 / 4). SKIP: routing and control-port (no Liquidsoap), piper and piper:pg (no voice files). Website: http 48, hostile 69 (was 64; +5 new checks), hostile canary 4 (was not run), site e2e 78, control room 22 on SQLite and PostgreSQL. Control Room: proxy (nginx) 24/24, security 71, e2e 84, csp 30, fuzz, ops-monitor 24, ops-watchdog 32, backup 50, dbcheck 54/55, and the rest as in session 28.
Setup this session: `apt-get update` then `apt-get install nginx icecast2` (both missing at the start), PostgreSQL 16 started with `pg_ctlcluster`, role `cr` / password `crtest` created, `npm ci` in both apps, both apps built before the first matrix run.

## Still known
- TRACE answers 500 on both apps (framework; block TRACE/TRACK at the reverse proxy, as documented).
- Unknown show/RJ/podcast ids: clean 404 but a logged `NoFallbackError` line was reported in earlier sessions (0 seen in this run's hostile check).
- cr build prints Turbopack file-tracing warnings (session 29 item; build rc 0; not re-examined).

## NOT VERIFIED (session 30)
The patched Next.js release (not published). Docker, AzuraCast, Liquidsoap routing and control port, Piper, Supabase, a CDN, a real PA or venue. Image optimisation against a real public AzuraCast host (only local mocks; the per-hop private-address check on redirects is from reading the source). The public-file guard behind nginx, with real audio players, with `If-Range` requests, and for any file other than `/demo/sample-episode.mp3`; the guard reads `process.cwd()/public`, so it assumes `next start` is run from the project folder (untested in a container or standalone output). The suggested nginx rules in college-radio/README.md. The hard-link canary and image-copy setup on a filesystem where hard links fail (the full-copy fallback was not run).

---
# HANDOFF: session 29 (Next.js 16.5.1 upgrade, delivered WITH KNOWN FAILURES at the owner's request; read this block first)

Owner decision: use the latest stable Next.js. Other pins unchanged: AzuraCast 0.23.7, Liquidsoap 2.4.5, bundled Icecast, Node 22.13+.

## Changed
next 15.5.29 -> 16.5.1 (and @next/env), react/react-dom ^19.3.1. src/middleware.ts -> src/proxy.ts (Node runtime). Removed the `eslint` key from cr/next.config.mjs. Website images.minimumCacheTTL: 60 (old default). Next rewrote tsconfig.json and next-env.d.ts. Both proxies answer 400 to malformed percent-encoding (Next 16 answered 500). No test was changed.

## Test results
Baseline on 15.5.29: 45 pass, 0 fail, 4 skip. On 16.5.1: 43 pass, 2 fail, 4 skip (no Liquidsoap, no Piper). npm audit: 0 vulnerabilities in both.

## Known issues
1. web:test:hostile, 4 of 64 checks fail:
   - Public files (e.g. /demo/sample-episode.mp3): bad Range headers give 500 (was 416); POST/PUT/PATCH/DELETE/OPTIONS give 500 (was 405). Also seen on a blank Next 16.5.1 app, and on 16.4.6 and a webpack build of the website. NOT FIXED. A pages/_error workaround did not build.
   - The summary "no 500" check fails for the same reason.
   - Image control check: Next 16 refuses to optimise images from local IPs (127.0.0.1 test mock) by default. Left secure; so the image redirect behaviour is not re-proved.
2. web:test:hostile:canary: Turbopack rejects the test's node_modules symlink outside the project, so the canary secret-leak check DID NOT RUN on 16.
3. cr build prints Turbopack file-tracing warnings.


## NOT VERIFIED (session 29)
Docker, AzuraCast, Liquidsoap routing, Piper, Supabase, a CDN, a real PA or venue, and image optimisation against a real public AzuraCast host. The 15 December 2026 Next.js security patch was not yet published.

---
# HANDOFF: session 28 (voice default, webhook masking, re-run; Supabase NOT done; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. Nothing has run on AzuraCast. SIMULATED stays default.

## Changelog (session 28)
1. Default Hindi voice: pratham (owner). No pronunciation problems reported so far. No code change (it is already the preselected voice). No transcript check: the recogniser model hosts tried did not resolve.
2. Supabase: NOT DONE. The direct host did not resolve from the sandbox; nothing was connected or run. Needs the Session pooler string and a reachable network; reset the password first (pasted in chat in sessions 26 and 28). Not stored in any file.
3. `sendWebhook()` (stream monitor, and so the watchdog and db-backup-check) no longer returns fetch's error text, which could include a webhook password. Two new checks in `ops-monitor-test.mjs` (24 total); one fails on the old code.
4. Owner: one administrator ("Dummy Admin") and one account maintainer ("Dummy Maintainer") as placeholders until the project is approved. Documented only; no accounts created.
5. Re-run: typecheck 0, parity OK (9 migrations, 15 tables), full matrix 49 rows = 45 PASS, 4 SKIP, 0 FAIL. SKIP: routing, control-port (no Liquidsoap); piper, piper:pg (voice files not attached this session).

## VERIFIED vs UNVERIFIED
VERIFIED: the above on local SQLite, PostgreSQL 16, Icecast, ffmpeg, nginx. UNVERIFIED: Piper this session, Supabase, AzuraCast, Liquidsoap routing, Docker, any CDN, a real PA or venue.

## Open decisions
Alert email list or channel; real administrator and maintainer names; CDN vendor checks; Supabase connection.

## Next steps
See docs/NEXT_SESSION_PROMPT.md (session 29).

---

# HANDOFF: session 27 (monitoring script built; Piper DONE in a follow-up turn; Supabase NOT done; read this block first)

Pins unchanged and final, as instructed: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s26.zip.

## Environment (session 27)
Ubuntu 24.04, Node 22.23.5, Piper 1.9.0 in a venv, icecast2, PostgreSQL 16 (restarted between steps), ffmpeg, nginx (apt). `npm ci` in both projects. No Docker, no AzuraCast, no Liquidsoap (routing and control-port are SKIP). `next-env.d.ts` in both projects unchanged.

## Changelog (session 27)
1. Task 1 Piper: **DONE (follow-up turn of session 27).** The first turn had only the two `.onnx` files (no `.onnx.json`; huggingface.co does not resolve from the sandbox). The owner then pasted the contents of both `.onnx.json` files in chat; they were saved next to the `.onnx` files (rebuilt from the pasted text; copies in `docs/piper-voice-configs/`; 157 phoneme symbols, ids 0-156, checked contiguous; a JSON file the owner downloaded themselves should be preferred if it differs). Piper 1.9.0 (`pip install piper-tts` in a venv; no apt espeak needed) produced speech with both voices `hi_IN-pratham-medium` and `hi_IN-priyamvada-medium` through the REAL adapter (`TTS_ENGINE=piper`, `PIPER_BIN`, `PIPER_MODEL_DIR`). NEW `scripts/piper-test.ts`, `npm run test:piper` and `:pg`: **33 checks PASS on SQLite and 33 on PostgreSQL**: status lists both voices; real 22050 Hz mono 16-bit WAV, about 1 s to synthesise a two-sentence Hindi text (5.7 s and 6.1 s of audio); shorter text gives a shorter clip; English text also works; the two voices differ; unknown voice 400, path as voice 400, voice without `.json` 500, empty folder 503, no temp files left; through a production server: preview, operator approve 403, no session 401, administrator approve 201 (ACTIVE, source tts), preview consumed (404 again), operator announce, worker completes with the SIMULATED result, audit log, library file is the speech. steps.txt: `cr:piper`, `cr:piper:pg`; matrix.sh records them as SKIP when PIPER_BIN / PIPER_MODEL_DIR are not set (that branch was not run through the matrix; the test itself exits 2 when unset: run). README "Text-to-speech" and OPERATOR_GUIDE updated. **NOT JUDGED: intelligibility.** No speech recogniser could be installed (model downloads blocked), so "real speech" is shown only by signal measurements (voiced share 67-70%, loudness variation 0.81-0.89) against the demo tone (83%, 0.50-0.53); thresholds were calibrated on these two voices and the tone, so the check is a heuristic. Sample clips (`piper-sample-pratham.wav`, `piper-sample-priyamvada.wav`) were given to the owner to listen to; the choice of default voice is open (the first voice alphabetically, pratham, is the default in the TTS page). Not run: Piper in Docker (not in the image), on the real server, speed under load.
2. Task 2 monitoring (approved by delegation): NEW `scripts/ops/db-backup-check.mjs` (database reachable; newest backup recent, manifest valid, SHA256SUMS verified, core tables not empty; webhook; exit 0/1/2/3), NEW `scripts/ops-dbcheck-test.mjs`, package.json scripts `db-backup-check`, `test:dbcheck`, `test:dbcheck:pg`; steps.txt: `cr:dbcheck`, `cr:dbcheck:pg`, and `web:build` moved BEFORE `cr:proxy` (fixes the session 26 FAIL). Server metrics: no script (documented). CDN spend: CDN's own alert and cap, no script (Bunny CDN RECOMMENDED, NOT CHOSEN, NOT TRIED). No migration (the script keeps no state); parity unchanged.
3. Docs: DEPLOY.md (new subsection, "Server metrics and CDN spend" decisions, NOT VERIFIED section), README, OPERATOR_GUIDE ("Decisions adopted by delegation"), MONITORING_DESIGN (status), SUPABASE_NOTES (session 27 status).
4. Task 3 Supabase: **NOT DONE.** No connection string was given in the first message, so nothing was contacted. See docs/SUPABASE_NOTES.md "Session 27 status" for the checks (empty throwaway project, percent-encoding, IPv6 direct host vs session pooler). The password typed in chat in session 26 should be rotated.
5. FOUND, NOT CHANGED: `stream-monitor.mjs` `sendWebhook()` returns Node's fetch error text as `detail`; for a webhook URL that contains `user:password@` that text includes the full URL, so the stream monitor can print the password to stderr. `db-backup-check` masks it (found by its own test). The same fix (mask `detail`) is not applied to the stream monitor, the venue watchdog or other callers: not in the task list.
6. Task 4 re-run (real exit codes, redirected to files): typecheck 0; parity 9 migrations, 15 tables identical; full matrix (BUDGET=150 STEP_TIMEOUT=280, 6 passes until ALL DONE): 49 rows = 47 PASS, 2 SKIP, 0 FAIL (the 45 older rows ran before the Piper work; no application code changed afterwards, only a test script, steps.txt, matrix.sh, package.json and docs; typecheck and parity were repeated after it). `cr:proxy` PASS 24/24 (with `web:build` ahead of it). New: dbcheck 54 (SQLite) and 55 (PostgreSQL) checks PASS. SKIP (liquidsoap not installed, UNVERIFIED): routing, control-port. `npm audit` 0 vulnerabilities in both.

## Owner decisions: ADOPTED BY DELEGATION (owner said in chat: "you confirm the defaults, whichever is best for my setup"; not a named-person sign-off)
Normal announcements over a live RJ: only when an operator triggers them, with ducking; random announcements never over a live RJ; forced always. Who may force: two or three named administrators (names to be supplied). Destination default: PA-only, web chosen deliberately; forced goes to both. Emergency fallback stream: yes (free host, last resort). Accounts: college-owned, two or three maintainers (names to be supplied). Monitors: stream monitor off the main VPS, watchdog on the venue PC, alerts to a shared channel or email list (address to be supplied). Availability: a few hours a month outside the festival, recover in about 5 minutes during it. Audience: design ceiling 15,000 via CDN/HLS, budget 1,500-3,000 concurrent. Monitoring: db-backup-check script; server metrics no script; CDN spend = CDN's alert and cap. CDN: Bunny CDN RECOMMENDED, NOT CHOSEN, NOT TRIED. Details in docs/OPERATOR_GUIDE.md.

## VERIFIED vs UNVERIFIED
VERIFIED: items 1, 2 and 6 on local SQLite and PostgreSQL 16 only, local Icecast, ffmpeg and nginx. UNVERIFIED: whether the Piper speech is intelligible and correct Hindi (nobody listened), Piper in Docker or on the server; Supabase; any CDN; routing and control-port (no Liquidsoap); anything on AzuraCast, a real PA, venue, Docker or a real backup store; `db-backup-check` defaults (26 h, core tables) are untuned; cron/systemd lines are examples; the adopted decisions were not exercised with real operators.

## Plan item status
Piper real speech: done and tested through the app (intelligibility not judged; owner to listen and choose a voice). Monitoring: db-backup-check done; server metrics and CDN spend decided as no script. Supabase: documented only. Decisions: recorded as adopted by delegation.

## Open decisions
Which Piper voice is the default (listen to the two sample clips); names of two or three forcing administrators and of the maintainers; alert address; CDN vendor checks (price in Asia/India, HLS caching, spend cap, college account); Supabase connection (throwaway project, string pasted in the first message); the rest of the owner list in earlier blocks.

## Next steps
See docs/NEXT_SESSION_PROMPT.md (session 28).

---

# HANDOFF: session 26 (task list done up to what needed a voice or owner decisions; read this block first)

Pins unchanged and final, as instructed: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s25-partial.zip.

## Environment (session 26)
Ubuntu 24.04, Node 22.23.5, icecast2, PostgreSQL 16 (stopped between steps; a keep-alive loop restarted it during the matrix), ffmpeg, nginx (apt, installed for the proxy test), Piper 1.9.0 in a venv. `npm ci` in both projects. No Docker, no AzuraCast, no Liquidsoap (routing and control-port are SKIP).

## Changelog (session 26)
1. Task 1 Piper: **NOT DONE.** No voice was attached. One download attempt (`python -m piper.download_voices en_US-lessac-medium`) failed: huggingface.co returned 403 from the session proxy. No other host tried. Piper has still never produced speech through this app. README "Text-to-speech" now points to the `piper-tts` package (the archived rhasspy/piper link was removed) and states the failed attempts. Docs only.
2. Task 2 schedule: owner CONFIRMED (answer in the session chat, not a signed record): Content > Shows > "Broadcast times" is the one programme schedule for the public website; AzuraCast playlists matched by hand; no AzuraCast API read. Recorded in docs/OPERATOR_GUIDE.md "Programme schedule".
3. Task 3 decisions: (a) separate emergency output: NO, keep forced priority on web/PA/both. (b) event-day calendar for random announcements: NO, keep allowed-hours + time zone. (c) monitoring: owner wants scripts for server metrics, CDN spend and database/backup completion. **Design written (docs/MONITORING_DESIGN.md), NOT approved, NOTHING built.** CDN spend needs the provider named. (d) Supabase: owner says PLANNED. Only docs/SUPABASE_NOTES.md written (what the code does, what to check); nothing tried against Supabase.
4. No application code, migration, test or script changed this session. next-env.d.ts files unchanged after the builds.
5. Task 4 re-run (all real exit codes, redirected to files): typecheck 0; parity 9 migrations, 15 tables identical; full matrix (BUDGET=150 STEP_TIMEOUT=280, several passes until ALL DONE): 45 rows. PASS: smoke 20, backend 16, worker 24, crossproc 16, admin 22, website 98, health 6 (8 on PG), security 71, random 54, fuzz, e2e 84, csp 30 on SQLite and PostgreSQL; ops-monitor 22, ops-watchdog 32, backup 50, backup:pg 50, random-mutations; website: npm test, lint, build, http 48, hostile 64, hostile canary 3, site e2e 78, control-room 22 on SQLite and PG; `npm audit` 0 vulnerabilities in both. SKIP (liquidsoap not installed, UNVERIFIED): routing, control-port.
6. **One FAIL recorded in the matrix: `cr:proxy` 0/2.** Cause: nginx was not installed and the website project had not been built yet (the matrix builds it later). After `apt-get install nginx` and with the website built, `npm run test:proxy` passed 24/24 (run by hand, rc 0). The matrix row still says FAIL; install nginx before the matrix and put `web:build` ahead of `cr:proxy` in steps.txt (not changed).

## VERIFIED vs UNVERIFIED
VERIFIED: items 5 and 6 on local SQLite and PostgreSQL 16 only. UNVERIFIED: Piper speech, routing and control-port (no Liquidsoap), anything on AzuraCast, a real PA, venue, CDN, Supabase or Docker; the rewritten Activity Log files vs the lost originals; everything listed as unverified in earlier blocks.

## Plan item status
Emergency output: not done by owner decision. Event-day calendar: not done by owner decision. Extra monitoring: designed only. Supabase: documented only. Piper real speech: not done (blocked). Schedule source: done (documented).

## Open decisions
Approve or change docs/MONITORING_DESIGN.md; CDN provider; where monitors run and who gets alerts; Supabase: which connection type and plan; plus the owner list in earlier blocks.

## Owner answers after the plan comparison (still session 26)
Owner delegated the defaults to Claude's recommendation, approved the monitoring recommendation (db/backup check only), and asked for a CDN pick (Bunny CDN recommended, NOT chosen, NOT tried). Owner supplied a Supabase connection string (password NOT stored in any file; needs percent-encoding, host may be unreachable; rotate it) and said a Piper voice was attached, but no voice file reached the session. See docs/NEXT_SESSION_PROMPT.md section "Owner decisions adopted in session 26".

## Next steps
See docs/NEXT_SESSION_PROMPT.md (session 27).

---

# HANDOFF: session 25 (PARTIAL: E attempted, F, G and the logs fix done; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s24-partial.zip. Scope of this session: E attempted (not finished), F (prompt rewrite), G (partial re-run), and a fix for the missing Activity Log (items 5 and 6). Application code changed: two new files only.

## Changelog (session 25)
1. E: Piper TTS **PARTLY: installed, NOT run end to end.** `pip install piper-tts` in a venv worked (Piper 1.9.0, `piper` command; `--output_file` is accepted, so the adapter's arguments match). **No voice model could be obtained**: huggingface.co (the only source of Piper voices) is blocked by this session's network allowlist; no other host was tried. So text -> wav, preview, approve and announce through the real adapter were NOT run, and no speech was produced. The demo tone was not presented as speech.
2. What WAS run (tsx, real adapter code, real Piper binary): with `TTS_ENGINE=piper` and no paths, status() = unavailable with the setup message and synthesize() = HTTP 503; with `PIPER_BIN` set to the real binary and an empty model dir, status() = unavailable "No .onnx voice models found" and synthesize() = 503. Piper itself with a missing model exits with "Unable to find voice" (a Python traceback, exit code not captured reliably in the check).
3. Docs: README "Text-to-speech (Piper)" got a short note on the pip install route and the voice download command, marked NOT VERIFIED. NEXT_SESSION_PROMPT.md rewritten for session 26 (F: finish E, then G; user-named scope only). Docs only for E/F; see item 6 for the one code change.
4. Found, not changed: README links the archived rhasspy/piper repo; current Piper is the `piper-tts` package (1.9.0 here). The adapter relies on the voice's `.onnx.json` sitting next to the `.onnx` (Piper's default lookup); not run.
5. (replaced by items 6 and 7: the earlier finding of the missing logs files is fixed.)
6. FIX (task 1 of the plan audit): the input zip was missing `src/app/api/logs/route.ts` and `src/app/(app)/logs/page.tsx`; both REWRITTEN this session (not the originals, which were not available). Written from `ActivityLog.tsx`, `storage.listLogs/logFacets` (already present) and the tests. GET `/api/logs`: guard `logs:view` (admin and operator 200, rj 403, no session 401); filters `from`, `to` (must be valid dates, else 400, normalised to ISO), `operator`, `action`, `status` (NUL bytes stripped, empty ignored, max 200 chars), `limit` (whole number, 400 if not 1 or more, capped at 500, default 200); returns `{ logs, facets }`. `/logs` page: redirects to /login without a session and to / without `logs:view`. Checked by hand on a production server (roles, bad limit/date, cap, NUL, filter + facets, page redirects, no errors in the server log). No migration, no change to existing files. Because the originals are unknown, small differences from them are possible (response details beyond what the tests and the component use).
7. Re-run after the fix, all with real exit codes: typecheck, `npm run build`, parity (9 migrations, 15 tables); SQLite and PostgreSQL: security 71/71, website 98, fuzz clean, e2e 84, csp 30, smoke 20; SQLite: admin 22, health 6. Earlier in this session (before the fix, no relevant change): backend 16, worker 24, crossproc 16, random 54 (SQLite), website project lint/test/build. NOT re-run after the fix: backend/worker/crossproc/admin/health/random on PostgreSQL, routing, control-port, proxy, random-mutations, website project http/hostile/site/control-room, the full matrix, ops tests (no code they use changed), `npm audit`. Test setup notes: PostgreSQL stops between steps (`pg_ctlcluster 16 main start`), `test:csp:pg` needs an empty database `crcsp` owned by cr, security/website tests need `npm run build` first.

## To finish E (needs a voice)
Either attach a voice (`<name>.onnx` plus `<name>.onnx.json`, e.g. en_US-lessac-medium) or allow huggingface.co for the session; then: set `TTS_ENGINE=piper`, `PIPER_BIN`, `PIPER_MODEL_DIR`, run the real adapter text -> wav, check duration and that the file is real speech (listen or transcribe), then preview -> admin approve -> announce through the app on SQLite, and record it here.

## VERIFIED vs UNVERIFIED
VERIFIED (session 25): Piper 1.9.0 installs and starts; adapter unavailable/503 paths with the real binary (item 2). UNVERIFIED: that the rewritten logs files match the lost originals in every detail, any Piper speech, preview/approve/announce with Piper, voice quality, Piper in the Docker image (not in the image), G re-run, everything listed as unverified in earlier blocks.

## Next steps
See docs/NEXT_SESSION_PROMPT.md: finish E (needs a voice), schedule decision, four gap decisions, then the remaining re-run and full matrix.

---

# HANDOFF: session 24 (PARTIAL: only D4 done, at the user's request; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s23-partial.zip. Scope of this session: D4 only. E and G NOT done. Scope D (D1-D4) is now complete.

## Environment (session 24)
Ubuntu 24.04, Node 22.23.5, ffmpeg (/usr/local/bin), icecast2 2.4.4 (apt, installed this session), PostgreSQL 16.16 (apt; `pg_ctlcluster 16 main start`; it was found stopped at the start of a later step and had to be restarted), `npm ci` in cr. No Docker, no Liquidsoap.

## Changelog (session 24)
1. D4 DONE. package.json: new scripts `stream-monitor`, `venue-watchdog`, `test:ops-monitor`, `test:ops-watchdog` (session 23 had added `backup`, `restore`, `test:backup`, `test:backup:pg`). scripts/session14-tools/steps.txt: `cr:ops-monitor`, `cr:ops-watchdog` (next to `cr:backup`, `cr:backup:pg`). scripts/session14-tools/matrix.sh: these two labels are recorded as SKIP (not FAIL) when `icecast2` or `ffmpeg` is missing, same pattern as the liquidsoap skip; the SKIP branch was exercised with a stripped PATH. No app code, migration or test script changed.
2. Docs: docs/DEPLOY.md new section "Operations scripts: stream monitor, venue watchdog, backup" (usage, exit codes, webhook payloads, scheduling examples, known limits, what was run, NOT VERIFIED), placed after the session 23 "Backup and restore scripts" subsection. README.md: short "Operations scripts" section + the four test commands in the Tests block. docs/OPERATOR_GUIDE.md: Daily-use item 6 (where stream/venue/backup tooling is documented, alert recipient undecided) and a NOT VERIFIED bullet.
3. Verified this session: `npm run test:ops-monitor` 22 PASS and `npm run test:ops-watchdog` 32 PASS (direct runs, and again through `matrix.sh` with the real step lines: 52 s and 37 s); `cr:backup` 50 PASS through matrix.sh; typecheck OK; both new npm scripts print usage and exit 2 without arguments; package.json parses.
4. Not re-run (no app code changed): the rest of the matrix, test:backup:pg after the final doc edits (code unchanged since its 50/50 run in session 23), website build, parity (run in session 23, unchanged).

## Known limits
Monitor: default threshold -50 dB / 5 s untuned; alerts on every failing run (no de-duplication). Watchdog: hung player not detected, URL credentials visible to the player in `ps`, SIGKILL of the watchdog leaves the player. Backup: see session 23 block. All tested on local Icecast 2.4.4 / SQLite / PostgreSQL only; cron and systemd examples in DEPLOY.md were not run.

## Not done this session / UNVERIFIED
E Piper TTS (not attempted), G re-run of affected tests plus typecheck, parity and website build (only typecheck and the ops/backup tests were run), everything listed as unverified in the session 23, 22, 21 and 20 blocks below.

## Next steps
Session 25: docs/NEXT_SESSION_PROMPT.md (E, G).

---

# HANDOFF: session 23 (PARTIAL: only D3 done, at the user's request; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s22-partial.zip. Scope of this session: D3 only. D4, E, G NOT done.

## Environment (session 23)
Ubuntu 24.04, Node 22.23.5, PostgreSQL 16.16 + pg_dump/pg_restore 16.16 (apt, started with `pg_ctlcluster 16 main start`, role cr/crtest), `npm ci` in cr. No Docker, no Liquidsoap, no Icecast/ffmpeg needed for D3.

## Changelog (session 23)
1. D3 DONE + TESTED: `scripts/ops/backup.mjs`, `scripts/ops/restore.mjs`, shared `scripts/ops/backup-lib.mjs` (all new, plain ESM, no app imports). Backup = database + audio in `cr-backup-<UTC>/` (700/600): `database.sqlite` (VACUUM INTO, online-safe) or `database.dump` (pg_dump -Fc inside one exported REPEATABLE READ snapshot), `audio.tgz`, `manifest.json` (per-table rows + sha256 content fingerprint, audio file hashes, migrations, consistency block), `SHA256SUMS`. Restore verifies checksums -> manifest -> audio archive safety -> staged audio vs manifest -> database (SQLite: copy + integrity_check + fingerprints, then move into place; PostgreSQL: pg_restore --clean --if-exists --single-transaction --no-owner --exit-on-error, then fingerprints) -> audio swap. Nothing is deleted: existing database / audio are renamed `.pre-restore-<time>`. `--yes` required, `--force` for a non-empty target, cross-kind restore refused. Exit 0 / 1 failed / 2 usage or refused. Full description, limits and NOT VERIFIED list: docs/DEPLOY.md "Backup and restore scripts".
2. DESIGN CHANGE from the session 21 plan: the plan said audio first, then database, "so rows never point at missing files". That is backwards for uploads (a file uploaded between the two steps leaves a row without its file in the archive). The script does database first, then audio, and ALSO checks every announcement row against the archive, records `consistency` in the manifest, warns, and exits 1 with `--strict`. A deletion between the two steps can still produce one warning; it is reported, not hidden.
3. D3 test: `node scripts/ops-backup-test.mjs` (SQLite) and `CR_TEST_DB=postgres node scripts/ops-backup-test.mjs` (PostgreSQL). **50 checks each, all PASS** (re-run after the last edit). Source made by the real app code through the new helper `scripts/backup-test-app.ts` (migrations + demo seed + real audio) plus unicode/quote/newline/NULL rows, a 300 kB upload and a deleted log id; every backup/restore is a real CLI run. Details in docs/DEPLOY.md. Mutation check on restore.mjs (SQLite suite): archive check removed -> 4 FAIL, checksum compare removed -> 9 FAIL, SQLite fingerprint compare removed -> 1 FAIL; file restored byte for byte afterwards.
4. Bugs found by running the test, fixed in the test or script before the final runs: the `--strict` check collided with a same-second backup directory name (backup refuses to reuse a directory; test now waits); PostgreSQL test database names must be lower case (test helper). No app code, migration or existing test changed.
5. Wiring added because the new test needs it: package.json scripts `backup`, `restore`, `test:backup`, `test:backup:pg`; steps.txt `cr:backup`, `cr:backup:pg`. D4 (monitor + watchdog entries, usage docs for the three tools) is still open. Dockerfile NOT changed.
6. Also re-run: typecheck OK, `npm run test:parity` OK (9 migrations, 15 tables).

## Known limits of D3 (repeated in DEPLOY.md)
The app image has no pg_dump: for docker compose the old `docker compose exec ... pg_dump` procedure remains the PostgreSQL path (unrun on a real stack). Not tried in a container, on another PostgreSQL major version, on a large database, on Windows/macOS, or while the app runs (unsupported: stop app and worker first). SHA256SUMS does not stop someone who rewrites the whole backup directory. Backups are not encrypted and nothing is uploaded off the server.

## Not done this session / UNVERIFIED
D4 (package.json/steps.txt for ops-monitor and ops-watchdog, usage docs for the three tools), E Piper, G full re-run (smoke/backend/worker/etc. and website build were NOT re-run; no app code changed), everything listed as unverified in the session 22, 21 and 20 blocks below.

## Next steps
Session 24: docs/NEXT_SESSION_PROMPT.md (D4, E, G).

---

# HANDOFF: session 22 (PARTIAL: only D2 done, at the user's request; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s21-partial.zip. Scope of this session: D2 only. D3, D4, E, G NOT done.

## Environment (session 22)
Ubuntu 24.04, Node 22.23.5, ffmpeg (/usr/local/bin), icecast2 2.4.4 (apt, installed this session), ps/pgrep. No Docker, no PostgreSQL started, no Liquidsoap (none needed for D2).

## Changelog (session 22)
1. D2 DONE + TESTED: `scripts/ops/venue-watchdog.mjs` (new). Long-running supervisor for the player that feeds the venue PA. Probe URL (reuses `probeHttp` from stream-monitor.mjs) -> start player (`--player "cmd {url}"`, whitespace-split, no shell, own process group) -> when it exits log DROP, back off 1, 2, 4 ... `--max-backoff` s (reset after a player that ran >= `--stable` s), probe, restart. DOWN webhook once downtime >= `--alert-after` (default 30 s; downtime runs from the drop until the player has been stable for `--stable` s, so a flapping player still alerts); RECOVERED once, after the player has been stable `--stable` s (default 20, or half of --alert-after if smaller; must be shorter than --alert-after, else usage error). A drop that is stable again sooner sends nothing (logged "RECOVERED ... short drop"). Webhook payload {status DOWN|RECOVERED, text, url (masked), detail, down_since, downtime_seconds, checked_at, host}; URL via `--webhook` or env `CR_WATCHDOG_WEBHOOK`; a failed webhook (one retry) goes to stderr and never stops the watchdog. SIGTERM/SIGINT: stop the player (SIGTERM, SIGKILL after 3 s), exit 0. Exit codes: 0 stopped by signal, 1 internal error, 2 usage (bad option, player command not found, no `{url}`).
2. D2 test: `node scripts/ops-watchdog-test.mjs`. **32 checks, all PASS** (run twice in a row) against a real local Icecast 2.4.4, real ffmpeg sources, a real ffmpeg "player" and a local webhook: usage errors; (1) running, no alert, credentials masked; (2) source killed -> DROP, PROBE_FAIL back-off 1/2/4 capped, exactly one DOWN, no repeat; (3) source restored -> new player, exactly one RECOVERED; (4) player SIGKILLed -> restarted in ~1.5 s, no alert, quiet recovery logged; (5) SIGTERM -> exit 0, no orphan player; (6) stream never up + webhook answering 500 -> WEBHOOK FAILED, watchdog survives, SIGINT exit 0; (7) env webhook, URL not printed. Not added to package.json, steps.txt or matrix.sh (that is D4).
3. Found while testing (design, not app code): with `--stable` >= `--alert-after` every recovery alerted. Fixed by the rule above (derived default + usage error). The first test run showed it; the test now uses alert-after 6 / stable 3.
4. `scripts/ops-monitor-test.mjs` re-run: 22 PASS (unchanged).
5. Nothing else changed: no app code, migration, existing test or other doc. Typecheck, parity, website build and the matrix were NOT re-run (no app code changed).

## Known limits of the watchdog (to be repeated in the D4 docs)
A player that hangs without exiting (e.g. a stalled VLC) is not detected; use ffmpeg-based players with `-rw_timeout`. Credentials in the URL are masked in logs/alerts but the player gets the real URL (visible in `ps` on that machine). If the watchdog is SIGKILLed the player keeps running. Not tested: ffplay/VLC/Mopidy, systemd, a real venue receiver (Raspberry Pi etc.), HTTPS streams, HLS, AzuraCast/icecast-kh.

## VERIFIED vs UNVERIFIED
VERIFIED (this session): watchdog behaviour in item 2, on local Icecast 2.4.4 + ffmpeg only; monitor test still 22/22.
UNVERIFIED: D3 backup/restore (still not written), D4 docs and package.json wiring (not done), E Piper (not attempted), G full matrix (not re-run); everything listed as unverified in the session 21 and 20 blocks below.

## Next steps
Session 23: docs/NEXT_SESSION_PROMPT.md (D3, D4, E, G). D4 must now cover three tools: stream-monitor, venue-watchdog, backup.

---

# HANDOFF: session 21 (PARTIAL: stopped early at the user's request, token budget; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s20.zip. Scope of this session was only task D (user said: complete only till D). Tasks E (Piper), G (full re-run) NOT done; F (NEXT_SESSION_PROMPT.md) rewritten for session 22.

## Environment (session 21)
Ubuntu 24.04.5, Node 22.23.5, ffmpeg 6.1.1 (/usr/local/bin), icecast2 2.4.4 (apt, installed this session), PostgreSQL 16 (apt; started with `pg_ctlcluster 16 main start`; role cr/crtest created), `npm ci` run in cr. No sqlite3 CLI, no Docker, Liquidsoap not installed (not needed). Icecast as root needs `<changeowner>nobody/nogroup</changeowner>` and a world-writable log dir (done in scripts/ops-testkit.mjs).

## Changelog (session 21)
1. D1 DONE + TESTED: `cr/scripts/ops/stream-monitor.mjs`. One-shot (cron/systemd timer). HTTP probe (status 200, audio content type, first bytes), then ffmpeg `silencedetect` for --seconds. Exit codes: 0 OK, 1 SILENT, 2 usage/ffmpeg missing, 3 UNAVAILABLE (HTTP error, connection refused, no data, stream ended early, stall). Optional webhook (`--webhook` or env CR_MONITOR_WEBHOOK; JSON POST, one retry; a failed webhook is printed to stderr and does NOT change the exit code; sent on non-OK, or always with --webhook-on-ok). Credentials in the URL are moved to an Authorization header and masked in output. Options: --seconds 15, --silence-db -50, --silence-sec 5, --json.
2. D1 test: `node scripts/ops-monitor-test.mjs` (helpers: `scripts/ops-testkit.mjs`). **22 checks, all PASS** against a real local Icecast 2.4.4 with real ffmpeg sources: tone (exit 0), fully silent (1), tone then silence (1, start time reported), 1 s dropout under a 3 s threshold (0, no false alarm; the same dropout IS detected at threshold 0.5 s, checked by hand once), missing mount 404 (3), source killed mid-sample (3), Icecast down (3), usage errors (2), webhook sent/not sent/on-ok/500 with retry/unreachable/env var and URL not printed. Not added to package.json or matrix.sh yet.
3. D2 venue receiver watchdog: **NOT WRITTEN. No script, no test.** Design agreed (below).
4. D3 backup and restore scripts: **NOT WRITTEN. No script, no test.** Design agreed (below). docs/DEPLOY.md "Backup and restore" (docker compose pg_dump / pg_restore / tar) is unchanged and still the only backup procedure, still unrun on a real stack.
5. Nothing else changed: no app code, migration, existing test or existing doc (only this file and NEXT_SESSION_PROMPT.md). Typecheck, parity, website build and the matrix were NOT re-run (no app code changed).

## Design for what is left of D (not built)
**Watchdog** `scripts/ops/venue-watchdog.mjs`: supervise a player command (`--player "ffplay -nodisp -autoexit -loglevel error -rw_timeout 10000000 {url}"`, whitespace-split, no shell). Loop: probe URL (HTTP 200 + audio + first bytes) -> start player -> when the player exits, log "drop", back off 1,2,4..30 s, retry. Webhook "DOWN" once downtime >= --alert-after seconds; "RECOVERED" once the player has run --stable seconds after a DOWN. SIGTERM kills the player child and exits 0. Limit to document: a player that hangs without exiting (VLC) is not detected; ffmpeg-based players use -rw_timeout. Test with ops-testkit: local Icecast + ffmpeg source, player `ffmpeg -loglevel error -i {url} -f null -`, local webhook; (1) running, (2) kill source -> drop + DOWN, (3) restart source -> restart + RECOVERED, (4) SIGKILL the player -> restarted, (5) SIGTERM watchdog -> no orphan player.
**Backup / restore** `scripts/ops/backup.mjs`, `restore.mjs` (plain .mjs, builtin node:sqlite + `pg`, read env like the app via @next/env): backup dir with SQLite `VACUUM INTO` copy or `pg_dump -Fc`, `audio.tgz` of DATA_DIR/audio (tar audio FIRST, DB after, so rows never point at missing files), `manifest.json` (db kind, migrations, per-table row count + content hash, audio file list with sha256; no passwords), `SHA256SUMS`, mode 700/600. Restore: verify checksums first; refuse unless `--yes`; SQLite refuses an existing db unless `--force` (moves it aside, never deletes); PG `pg_restore --clean --if-exists --single-transaction --no-owner`; audio extracted to a temp dir, tar paths checked (no absolute, no `..`, no links), old audio moved to `audio.pre-restore-<ts>`; then recompute fingerprints and compare with the manifest. Test (tsx, CR_TEST_DB sqlite|postgres): build a real DB with the app's migrations + seed + real audio files, back up, restore into a NEW database/data dir, compare every table's rows and every audio file's sha256 with the source; also tamper tests (corrupt archive -> refused, missing --yes -> refused). pg_dump/pg_restore are on the host (/usr/bin); they are NOT in the app Docker image.

## VERIFIED vs UNVERIFIED
VERIFIED (this session): stream-monitor behaviour listed in item 2, on local Icecast 2.4.4 + ffmpeg 6.1.1 only.
UNVERIFIED: watchdog and backup/restore (do not exist yet); the monitor against AzuraCast/icecast-kh, a real station, HLS, or from a cron/systemd timer; the webhook against Slack/Discord/any real service (payload has `text`, generic JSON); Piper TTS (task E not attempted); everything listed as unverified in the session 20 block below.

## Open decisions (unchanged, need the owner)
1. Schedule-source decision (OPERATOR_GUIDE "Programme schedule"). 2. Reword the Priority hint? 3. Normal announcements over a live RJ? 4. Who may force, PA/web/both, emergency fallback stream, account owners/maintainers. 5. Operators forcing by default? New: 6. Where should the monitor run and who receives its webhook alerts?

## Next steps
Session 22: see docs/NEXT_SESSION_PROMPT.md (finish D2 and D3 with tests, add the three ops tests to package.json and matrix.sh, then E and G, update docs: README/OPERATOR_GUIDE/DEPLOY mention of the scripts, each ending NOT VERIFIED).

---
# HANDOFF: session 20 (VERIFICATION ONLY; read this block first; session 21 tasks are under "Next steps")

Pins unchanged and final, not debated: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s19.zip (SHA-256 4d04474cdb0791afb0d1974c1dbdccc2ca514ad2c4f04a7cbb02c9caeabdfb4e).

## Environment (session 20)
Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, PostgreSQL 16 (apt, role cr/crtest), nginx 1.24.0 (apt), icecast2 2.4.4 (apt), ffmpeg, Playwright Chromium (/opt/pw-browsers). **Liquidsoap 2.4.5 INSTALLED** from the GitHub release .deb (liquidsoap_2.4.5-ubuntu-noble-ocaml4.14.2-2_amd64.deb; `liquidsoap --version` = 2.4.5), so routing and control-port ran. A `docker` client exists but no daemon: Docker/AzuraCast not used.

## Changelog (session 20)
1. No application code, migration, script, test or document content changed. The three "Next steps" of session 19 are all owner/manual (first deployment, licensing answers, venue rehearsal), so none could be done here.
2. Fresh `npm ci` + `npm run build` in both projects, then the full matrix once (41 steps, all PASS): cr typecheck, parity, smoke 20, backend 16, worker 24, crossproc 16, admin 22, website 98, health 6/8, security 71, random 54, fuzz, routing, control-port 65, e2e 84, csp 30, proxy 24 (apt nginx), the same on PostgreSQL, random-mutations (restored, random.ts byte-identical to input), web npm-test/lint/build, http 48, hostile 64 (+canary 3), site 78, control-room two-app 22 (SQLite and PG), `npm audit` 0 in both.
3. This also covers session 19, which ran no tests: the documents-only change broke nothing.

## Security findings
None new. Carried over unchanged: TRACE/TRACK mitigated with apt nginx only (Docker `proxy` untested), Low; direct TRACE to the app answers 500 (framework limit), Low.

## VERIFIED vs UNVERIFIED
VERIFIED (run this session): everything in the matrix above, including Liquidsoap 2.4.5 routing + control port (standalone, mocked backend), simulated backend, nginx method whitelist (apt nginx 1.24.0).
UNVERIFIED: AzuraCast 0.23.7 in any part; Docker build and compose; `proxy` container (nginx:1.27-alpine); AzuraCast HLS; CDN; real PA or broadcast; loadtest against a real server; UI by hand; everything the session 19 documents describe (BUTT/Mixxx, VLC/Mopidy, PA, UPS, hotspot, latency, backup/restore, credential rotation); licensing positions (none obtained).

## Open decisions (unchanged, need the owner)
1. Confirm the schedule-source decision (Control Room "Broadcast times" = the one website schedule; AzuraCast playlists matched by hand). 2. Reword the Priority hint? 3. Should normal announcements play over a live RJ? 4. Who may force, which messages go to PA / web / both, emergency fallback stream, account owners and maintainers. 5. Whether operators ever get forcing by default.

## Next steps
**Session 21 (task-first, no Docker/AzuraCast): full prompt in docs/NEXT_SESSION_PROMPT.md.** Scope D: stream monitor (ffmpeg silencedetect vs local Icecast, exit codes, optional webhook), venue receiver watchdog (reconnect + alert), backup/restore scripts (DB + audio, real backup then restore on SQLite and PostgreSQL, data compared). E: try installing Piper TTS; run the real adapter if it works, else leave documented as unverified; never present the demo tone as speech. F: NEXT_SESSION_PROMPT.md already replaced (Docker items only as owner/manual). G: re-run affected tests + typecheck + parity + website build. Not started: this block only records the plan.
Owner/manual afterwards: 1. Owner confirms item 1 above. 2. Docker + AzuraCast first deployment (owner, manual): docs/FIRST_DEPLOY_RUNBOOK.md; then fix the session 19 docs against the real station. 3. Licensing answers (LICENSING_CHECKLIST.md). 4. Venue rehearsal (VENUE_PA.md). 5. Enable random announcements only after a dry run.

## Commands
As in the session 17 block. Matrix: `cd cr; BUDGET=150 STEP_TIMEOUT=280 bash scripts/session14-tools/matrix.sh` (repeat until ALL DONE).

---

# HANDOFF: session 19 (DOCUMENTS ONLY; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist, NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s18.zip (SHA-256 7b90e07524b1d58da02761d5d435b79eeb8bc20117668e968feea25195d1028a). Docker/AzuraCast work and docs/FIRST_DEPLOY_RUNBOOK.md untouched (the owner does these by hand).

## Environment (session 19)
Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, Python 3.12.3, ffmpeg at /usr/local/bin. NOT present this session: PostgreSQL, nginx, Liquidsoap, icecast2, Docker. No `npm ci`, no build, no test was run (documents only), so no result from sessions 17/18 was re-checked here.

## Changelog (session 19)
1. Item A DONE (as documents; unverified content): cr/docs/OPERATOR_GUIDE.md (includes a section titled exactly "Programme schedule"), RJ_GUIDE.md, VENUE_PA.md, LICENSING_CHECKLIST.md (questions and checklists only, no legal claims), HANDOVER.md. Each ends with "NOT VERIFIED". README.md got a short index of them.
2. Item B: the decision is now written in OPERATOR_GUIDE "Programme schedule" and here: **Control Room Content > Shows > "Broadcast times" = the ONE programme schedule for the public website; AzuraCast playlist schedules are set to match by hand; there is no automatic link.** **STATUS: PROPOSED, AWAITING THE OWNER'S CONFIRMATION.** The warning in ContentView.tsx (unchanged) already points to that section, which now exists.
3. No application code, migration, script or test changed. Item C (random default time zone Asia/Kolkata, migration 009) not touched.
4. Checks run: the five files exist, the "Programme schedule" heading is exact, every doc ends with NOT VERIFIED, every docs/ path they reference exists. Content was written from the repo's code and docs plus the plan; BUTT/Mixxx fields, AzuraCast DJ port and menu names are from general knowledge and flagged.

## Found while writing (not changed)
- Wording mismatch, Low: the hint under the Priority buttons (PrioritySelector.tsx) says Priority "does not interrupt a live broadcast", but on a real backend the confirmation dialog says a forced announcement cuts in and replaces music and any live DJ. True only in SIMULATED mode. No test shows a bug, so left alone: owner to decide whether to reword.
- Normal announcements rank above a live RJ in the routing design (forced > normal > live > scheduled > fallback), so they play (ducked) over a live RJ. The plan's flowchart agrees; the RJ guide says so. Confirm it is wanted.

## VERIFIED vs UNVERIFIED
VERIFIED (session 19): file/heading/reference checks above only. UNVERIFIED: everything the documents describe (AzuraCast, BUTT/Mixxx against AzuraCast, VLC/Mopidy, PA, UPS, hotspot, latency, backup/restore, credential rotation), licensing positions (none obtained), and all earlier UNVERIFIED items (session 17 block).

## Open decisions
1. Confirm or change the schedule-source decision (above).
2. Reword the Priority hint? 3. Should normal announcements play over a live RJ? 4. Who may force, which messages go to PA / web / both, emergency fallback stream, account owners and maintainers (plan section 12). 5. Earlier: whether operators ever get forcing by default.

## Next steps
1. Owner confirms item 1. 2. Docker + AzuraCast first deployment (owner, manual): docs/FIRST_DEPLOY_RUNBOOK.md; then check the new docs against the real station and fix them. 3. Obtain licensing answers (LICENSING_CHECKLIST.md). 4. Venue rehearsal (VENUE_PA.md). 5. Enable random announcements only after a dry run.

---
# HANDOFF: session 18 (PARTIAL: stopped early at the user's request; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. **Nothing has run on AzuraCast.** SIMULATED stays default. Input zip: college-radio-both-s17.zip (SHA-256 2a052cba990c5cb72bc3fba628035115ca193dbc25395732fa1fafadc43c03e1).

## Environment (session 18)
Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, PostgreSQL 16 (apt, role cr/crtest), Playwright Chromium (/opt/pw-browsers). NOT installed: nginx, Liquidsoap, icecast2. A `docker` client binary exists but was deliberately not used (Docker/AzuraCast work is the owner's, manual).

## Changelog (session 18)
1. Item C DONE: migration 009_random_default_timezone.sql (sqlite + postgres): an untouched random_settings row (UTC, disabled, never saved) becomes Asia/Kolkata; a row an administrator saved or enabled is never changed. Column DEFAULT in 007 stays 'UTC' (SQLite needs a table rebuild to change it; row id 1 always exists). random-test.ts 50 -> 54 checks (fresh default, migration on untouched / saved / enabled rows). UI hint and docs/RANDOM_ANNOUNCEMENTS.md updated. Parity: 9 migrations, 15 tables.
2. Item B PARTLY: warning added on the Website content page, shows tab only (ContentView.tsx, data-testid schedule-source-warning); test:csp 27 -> 30 checks. **The decision is NOT yet recorded in a document.** Intended decision (needs the owner's confirmation): the Control Room show "Broadcast times" are the ONE programme schedule for the public website; AzuraCast playlist schedules must be set to match by hand. The warning text points to docs/OPERATOR_GUIDE.md "Programme schedule", which DOES NOT EXIST yet.
3. Item A NOT DONE: VENUE_PA.md, RJ_GUIDE.md, OPERATOR_GUIDE.md, LICENSING_CHECKLIST.md, HANDOVER.md were not written.
4. Tests re-run (affected only): typecheck; parity; smoke 20, backend 16, worker 24, crossproc 16, admin 22, website 98, health 6/8, security 71, e2e 84, random 54, csp 30 (SQLite and :pg each); fuzz (SQLite) clean; website `npm run build` and `npm test` OK. NOT re-run: fuzz:pg, random-mutations, routing, control-port, proxy (no Liquidsoap/nginx here), website http/hostile/site/control-room.

## Next steps
1. Write the five docs in cr/docs/ (each ends with "NOT VERIFIED"; licensing = questions only), including OPERATOR_GUIDE "Programme schedule".
2. Confirm or change the schedule-source decision.
3. Docker + AzuraCast runbook (owner, manual).

---
# HANDOFF: session 17 (COMPLETE; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist, NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays the default. Input zip: college-radio-both-s16.zip. No application code, migration or test was changed this session (verification only); the session 16 block below stays valid for everything else.

## Environment (session 17)
Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, PostgreSQL 16.16 (apt; role cr/crtest), nginx 1.24.0 (apt), icecast2 2.4.4 (apt), ffmpeg 6.1.1, Playwright 1.63.0 (Chromium in /opt/pw-browsers; PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright), **Liquidsoap 2.4.5** (installed this session), no Docker (`docker: command not found`), so no AzuraCast, no runbook, no `proxy` container.

Liquidsoap 2.4.5 install that worked: `apt-get update` (complete, not truncated), then download the GitHub release asset `liquidsoap_2.4.5-ubuntu-noble-ocaml4.14.2-2_amd64.deb` from https://github.com/savonet/liquidsoap/releases/download/v2.4.5/ (13,397,442 bytes, SHA-256 1e0233bf152baffdaa0fb61d8c86d4879cab440d5310711242897b9bc739b943 as downloaded here) and `apt-get install -y ./that.deb`. In session 16 the release was 404/403; this session the release page and asset download returned 200 (the API still returned 403, repo.liquidsoap.info does not resolve). `liquidsoap --version` prints 2.4.5.

## Changelog (session 17)
1. Installed Liquidsoap 2.4.5, PostgreSQL, nginx, icecast2; `npm ci` + `npm run build` in both projects.
2. Ran `test:routing` (all routing checks passed) and `test:control-port` (all 65 checks passed) first, standalone Liquidsoap 2.4.5, then the whole matrix. Both are VERIFIED again (standalone Liquidsoap only, not AzuraCast).
3. Full matrix, foreground slices: 41 PASS, 0 SKIP, 0 FAIL (steps.txt has 41 lines; the session 16 text said 38+2 = 40, a miscount of one).
4. No code changed, no migration added (parity unchanged: 8 migrations, 15 tables).

## Matrix (session 17; results in /tmp/cr-matrix/results.tsv)
41 PASS: cr typecheck, parity, smoke 20, backend 16, worker 24, crossproc 16, admin 22, website 98, health 6 (8 on pg), security 71, random 50, fuzz, routing, control-port 65, e2e 84, csp 27, proxy 24 (apt nginx), each DB-backed test also on :pg, random-mutations (all detected, restored), web: npm-test, lint, build, http 48, hostile 64, canary 3, site 78, control-room 22 on both DBs, `npm audit` 0 vulnerabilities in both.

## Security findings
No new findings (no code changed). Carried over, unchanged: TRACE/TRACK mitigated with apt nginx only (Docker `proxy` untested), Low; direct TRACE to the app answers 500 (framework limit), Low. Session 16 findings stay FIXED (PUT /api/random object toString 500, Low; operator-wide forcing, Medium). Tool-side `npm audit`: 0.

## VERIFIED vs UNVERIFIED
VERIFIED (run this session): everything in the matrix incl. Liquidsoap 2.4.5 routing + control port (standalone, mocked backend), simulated backend, random engine and forced-permission rules, nginx method whitelist with apt nginx 1.24.0.
UNVERIFIED: AzuraCast 0.23.7 in any part; Docker build and compose; `proxy` container (nginx:1.27-alpine); AzuraCast HLS and the exact 0.23.7 screens/URL; CDN; real PA or broadcast; loadtest against a real server (the session 16 local-rig numbers were not repeated); UI by hand.

## Open decisions
Default random time zone is UTC (admin must set Asia/Kolkata or similar). Whether operators should ever get forcing by default. Whether the live-RJ check should also cover AzuraCast "streamer" status on a real station.

## Next steps
1. A machine with Docker + registry access: docs/FIRST_DEPLOY_RUNBOOK.md (AzuraCast 0.23.7), Docker `proxy`, real HLS, then loadtest against it.
2. Enable random announcements only after a dry run on the real station.
(Step 1 of session 16, Liquidsoap 2.4.5 tests, is done.)

## Commands
Setup: `apt-get update`, `apt-get install postgresql nginx icecast2 curl ffmpeg ./liquidsoap_2.4.5-ubuntu-noble-ocaml4.14.2-2_amd64.deb`; `pg_ctlcluster 16 main start`; `su postgres -c "psql -c \"CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'\""`; `npm ci` + `npm run build` in BOTH projects; `export PGPASSWORD=crtest PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`. Matrix (foreground, resumable, repeat until ALL DONE): `cd cr; BUDGET=150 STEP_TIMEOUT=280 bash scripts/session14-tools/matrix.sh`. Single tests: see session 16 block. A sandbox call stops at 300 s.

---
# HANDOFF: session 16 (COMPLETE except Liquidsoap-dependent checks; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist, NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays the default. Input zip: college-radio-both-s15-wip.zip. Older blocks (sessions 2-13) are in `docs/HISTORY.md`; the session 14 block below is the previous full-matrix record.

## Environment (session 16)
Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, PostgreSQL 16.16 (role cr/crtest), nginx 1.24.0 (apt), icecast2 2.4.4, ffmpeg 6.1.1, Playwright 1.63.0 (Chromium in /opt/pw-browsers; PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright), no Docker. **Liquidsoap 2.4.5 NOT installable**: GitHub release 404/403, API 403, repo.liquidsoap.info unreachable, apt only has 2.2.4. So `test:routing` and `test:control-port` were SKIPPED = UNVERIFIED this session (they last passed in session 14).

## Changelog (session 16)
1. random-test.ts fixed (test harness bug: audit loop never re-armed the feature); 50 checks pass on SQLite and PostgreSQL.
2. `scripts/session15-tools/run-random-mutations.sh`: nine safeguards switched off one at a time, all detected (audit mutation is caught by a crash in an earlier check), restored by checksum, no markers left.
3. API-level tests: e2e 46 -> 84 checks (operator has no forcing by default, grant/revoke/audit on an existing session, rj never grantable, /api/users and /api/random roles + origin + validation, operator can pause but not PUT, scheduled forced entry re-checked against creator's current grant); security 64 -> 71; admin 20 -> 22 (can_force admin 1, operator 0); fuzz includes the new routes; csp-browser opens /random and /users (27 checks).
4. Load test: `college-radio/scripts/loadtest.mjs` (+ `loadtest-local.mjs`, `npm run loadtest`, `loadtest:local`, docs/LOADTEST.md). Local rig (ffmpeg HLS, mock AzuraCast, real website, apt nginx): 25 listeners 0 failures; 300 listeners x 32 s: 7413 requests, 47 Mbit/s, 0 failures, now-playing from 300 listeners = 3 upstream calls. NOT a CDN or AzuraCast test.
5. HANDOFF sessions 2-13 moved to docs/HISTORY.md; NEXT_SESSION_PROMPT.md rewritten for session 17.
6. Docs: docs/RANDOM_ANNOUNCEMENTS.md; README role notes rewritten (announcement:force + per-user grant); runbook wording; website README load-test section.
7. Full matrix run once (below). matrix.sh now uses relative paths and SKIPs routing/control-port when `liquidsoap` is missing.

## Matrix (session 16; cr unless prefixed web:)
38 PASS, 2 SKIP, 0 FAIL: typecheck, parity (8 migrations, 15 tables), smoke 20, backend 16, worker 24, crossproc 16, admin 22, website 98, health 6/8, security 71, random 50, e2e 84, fuzz, csp 27, proxy 24, each DB-backed test also on :pg, random-mutations, web npm-test/lint/build/http 48/hostile 64/canary 3/site 78/control-room 22 (both DBs), `npm audit` 0 vulnerabilities in both. **SKIP (UNVERIFIED): cr:routing, cr:control-port.** Note: web:test:site FAILED once in the first matrix slice because a stale site.e2e process from my own interrupted run held ports 5901+; it passed 77/78 when run clean and again via the matrix. Sandbox note: background processes die when a tool call returns; run matrix.sh in foreground slices (`BUDGET=150 STEP_TIMEOUT=200 bash scripts/session14-tools/matrix.sh`, resumable; results in /tmp/cr-matrix/results.tsv).

## Security findings (severity is my rating)
- PUT /api/random answered 500 for `allowed_from`/`allowed_to` objects with their own toString (admin only): Low, FIXED (typeof check) + regression check + fuzz clean both DBs.
- Forcing was operator-wide: Medium (accountability), FIXED in s15/s16: per-user grant, audited, re-checked at schedule time.
- Carried over, unchanged: TRACE/TRACK mitigated with apt nginx only (Docker proxy untested); direct TRACE 500 (framework).

## VERIFIED vs UNVERIFIED
VERIFIED (run this session, simulated backend / mocks): everything in the matrix above except the two skips; random engine safeguards; forced-permission rules; load rig. UNVERIFIED: Liquidsoap routing + control port this session; AzuraCast 0.23.7 in any part; Docker build and compose; the `proxy` container; AzuraCast HLS; CDN; real PA/broadcast; UI pages were opened in Chromium only by test:csp (load + no CSP violations), not exercised by hand.

## Decisions taken (keep)
Random: clip needs its own tick AND an enabled category; category has one destination (default WEB_ONLY); never forced; live-RJ unknown blocks on a real backend (not simulated); queue must be empty; blocked slot retried each tick, audited once per reason; enabling/resuming starts a fresh countdown; time zone explicit (default UTC). Forced: operator loses forcing until granted; RJ never; existing admins keep it. Validators reject non-string time fields with 400.

## Open decisions
Default random time zone is UTC (admin must set Asia/Kolkata or similar). Whether operators should ever get forcing by default. Whether the live-RJ check should also cover AzuraCast "streamer" status once a real station exists.

## Next steps
1. A machine with Liquidsoap 2.4.5: run `test:routing`, `test:control-port`, then the matrix.
2. A machine with Docker + registry access: docs/FIRST_DEPLOY_RUNBOOK.md (AzuraCast 0.23.7), Docker `proxy`, real HLS, then repeat the loadtest against it.
3. Enable random announcements only after a dry run on the real station.

## Commands
Setup: `apt-get install postgresql nginx icecast2 curl ffmpeg`; Liquidsoap 2.4.5 deb; `pg_ctlcluster 16 main start`; `CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'`; `npm ci` + `npm run build` in BOTH projects; `export PGPASSWORD=crtest PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers`. cr: `npm run typecheck`, `test:parity`, `test:smoke|backend|worker|crossproc|admin|website|health|security|random|fuzz` (+`:pg`), `test:e2e` (+`:pg`), `test:routing`, `test:control-port`, `test:csp` (`:pg` empty DB), `test:proxy`, `scripts/session15-tools/run-random-mutations.sh`. website: `npm test`, lint, build, `test:http|hostile|hostile:canary|site|control-room`, `loadtest`, `loadtest:local`, `npm audit`. A sandbox call stops at 300 s.

---
# HANDOFF: session 14 (COMPLETE; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist, NOT adopted. **Nothing has run on AzuraCast.** SIMULATED stays the default; banner states unchanged. Input zip college-radio-both-s13-wip.zip, SHA-256 136a4afc5bfbbc799741b22fc6020fd573a446893a74a0dd15a0c54899a18aab.

## Environment (session 14)
`docker info`, `docker pull hello-world`, `docker pull ghcr.io/azuracast/azuracast:0.23.7`: all `docker: command not found` (no Docker client at all). So: no AzuraCast, no FIRST_DEPLOY_RUNBOOK, no `proxy` container, no HLS on a real server, no image build. Ubuntu 24.04.5, Node 22.23.5, npm 10.9.9, Next 15.5.29 (both apps), hls.js 1.7.5, Playwright 1.63.0 (Chromium), PostgreSQL 16.16, nginx 1.24.0 (apt), Liquidsoap 2.4.5, Icecast 2.4.4, ffmpeg 6.1.1.

## DONE and RUN (fresh, session 14)
- Item 7: website mutations, one at a time (build into .next-e2e, `test:site`, restore by checksum, `grep MUTATION src` = 0 each time). All three FAILED the suite as required: nonce removed in college-radio/src/lib/csp.ts (CSP nonce, per-request nonce, script-tag nonce checks fail); nowPlayingCache TTL ignored (cache-period call count, new call after TTL, recovery, default stale window fail); siteContent TTL ignored (fresh-data banner, 16 requests = 1 Control Room call, new call after period fail). cr mutations from session 13 (content validation, nonce, retention sweep): RESTORED runs pass (`test:website` 98, `test:csp` 25).
- Item 8: FULL matrix, 38/38 steps PASS, 0 FAIL on SQLite and PostgreSQL. `npm audit`: 0 vulnerabilities in both projects. Table below.
- Item 9: docs re-read against code. Checked: every env variable read by the website and by cr appears in an `.env.example`/README/docs (one gap found: `DATA_DIR`, now in cr/.env.example); defaults and ranges (NOWPLAYING 8 s / 30 s, 1-30 and 0-300; CONTENT 60 s / 3600 s, 0-3600 and 0-604800; REQUEST_CONTACT_RETENTION_DAYS 30, 0 = keep) match the code; the four banner texts in the README match DemoBanner.tsx; the HLS_AND_CDN claims about the player (HLS first, up to 4 network retries with growing delays up to 8 s, media recovery twice, then Icecast, status "(HLS)"/"(direct stream)", CSP adds the HLS origin) match PlayerProvider.tsx/LivePlayer.tsx/csp.ts. Fixes: `test:site` duration in website README and script header (was "about 4 minutes", measured 130 s incl. build); DATA_DIR line. AzuraCast parts of HLS_AND_CDN stay checklist-only (UNVERIFIED).
- Test defect fixed: cr/scripts/fuzz.ts LEAK regex matched the demo album "Stacks" (the demo track rotates with the clock, about 19% of the time), giving 397 false leaks. Now `\bstack\b(?!s)`. Fuzz passes on both DBs.

## Matrix (cr unless prefixed web:; SQLite unless :pg)
| step | status | time | summary |
|---|---|---|---|
| cr:typecheck | PASS | 8s |  |
| cr:parity | PASS | 0s |  |
| cr:smoke | PASS | 1s | 20 checks passed |
| cr:backend | PASS | 1s | 16 checks passed |
| cr:worker | PASS | 9s | 24 checks passed |
| cr:crossproc | PASS | 9s | 16 checks passed |
| cr:admin | PASS | 5s | 20 checks passed |
| cr:website | PASS | 5s | 98 checks passed |
| cr:health | PASS | 3s | 6 checks passed |
| cr:security | PASS | 7s | all 64 security checks passed (sqlite) |
| cr:routing | PASS | 65s | all routing checks passed |
| cr:control-port | PASS | 34s | all 65 control port checks passed |
| cr:fuzz | PASS | 58s |  |
| cr:e2e | PASS | 11s | 46 checks passed |
| cr:csp | PASS | 16s | all 25 control room CSP checks passed |
| cr:proxy | PASS | 3s | 24/24 checks passed (nginx from apt, not Docker). |
| cr:smoke:pg | PASS | 1s | 20 checks passed |
| cr:backend:pg | PASS | 1s | 16 checks passed |
| cr:worker:pg | PASS | 9s | 24 checks passed |
| cr:crossproc:pg | PASS | 10s | 16 checks passed |
| cr:admin:pg | PASS | 6s | 20 checks passed |
| cr:website:pg | PASS | 6s | 98 checks passed |
| cr:health:pg | PASS | 3s | 8 checks passed |
| cr:security:pg | PASS | 7s | all 64 security checks passed (postgres) |
| cr:fuzz:pg | PASS | 67s |  |
| cr:e2e:pg | PASS | 13s | 46 checks passed |
| cr:csp:pg | PASS | 17s | all 25 control room CSP checks passed |
| web:npm-test | PASS | 0s | links ok |
| web:lint | PASS | 5s |  |
| web:build | PASS | 24s |  |
| web:test:http | PASS | 7s | all 48 website HTTP checks passed |
| web:test:hostile | PASS | 25s | all 64 hostile checks passed |
| web:test:hostile:canary | PASS | 28s | all 3 hostile checks passed |
| web:test:site | PASS | 130s | all 78 site e2e checks passed |
| web:control-room:sqlite | PASS | 16s | all 22 two-app checks passed |
| web:control-room:pg | PASS | 18s | all 22 two-app checks passed |
| web:audit | PASS | 0s | found 0 vulnerabilities |
| cr:audit | PASS | 1s | found 0 vulnerabilities |

(parity = 6 migrations, 13 tables identical in SQLite and PostgreSQL. fuzz: 0 responses of 500 or more. `test:site` full run counts 78 (77 + its own build check).)

## NOT VERIFIED (unchanged by this session)
AzuraCast 0.23.7 (any part), the Docker build and compose stack, the `proxy` container (nginx:1.27-alpine; only apt nginx 1.24.0 was tested), AzuraCast HLS and the exact 0.23.7 screens and .m3u8 URL, CDN behaviour, real announcement routing against AzuraCast (Liquidsoap tests run standalone), real listener load, direct TRACE still 500 (framework limit).

## Security findings (status now; severity is my rating)
- 7 CSP did not restrict scripts (Medium): FIXED on both apps (nonce + strict-dynamic), verified in Chromium; both nonce mutations make a test fail.
- 9 Song-request contact kept indefinitely (Medium, privacy): FIXED (sweep + "Erase contact"; default 30 days); sweep-disabled mutation fails test:website; restored run passes on both DBs.
- 3 TRACE/TRACK (Low): MITIGATED and TESTED with apt nginx 1.24.0 (method whitelist; 24 checks); Docker proxy service untested; direct TRACE to the app still 500.
- New, test-only (Info): fuzz leak false positive (see above).

## Decisions taken (keep)
Retention erases contact and requester name, keeps song and status; slots from a validated text field in shows; website read key separate from requests key; page CSP allows https: for media and unsafe-inline for styles only; root loading.tsx removed so unknown ids give a real 404; nginx example uses a method whitelist (error_page 405 + named location); HLS doc says the exact 0.23.7 UI label and URL are unconfirmed; fuzz leak regex word-exact.

## Next steps
1. On a machine with Docker and registry access: run docs/FIRST_DEPLOY_RUNBOOK.md (AzuraCast 0.23.7 + routing script), start the `proxy` service, try HLS_AND_CDN.md and record the real screens and URL.
2. Festival rehearsal only after that, with measurements from the runbook.

## Commands
Setup: `apt-get install postgresql icecast2 nginx curl ffmpeg`; Liquidsoap 2.4.5 noble .deb (GitHub release); `pg_ctlcluster 16 main start`; `CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'`; `npm ci` then `npm run build` in BOTH; `export PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright`. cr: `npm run typecheck`, `test:parity`, `test:smoke|backend|worker|crossproc|admin|website|health|security|fuzz` (+`:pg`), `test:e2e` (+`:pg`), `test:routing`, `test:control-port`, `test:csp` (`test:csp:pg` empty DB), `test:proxy`. website: `npm test`, `npm run lint`, `build`, `test:http`, `test:hostile`, `test:hostile:canary`, `test:site`, `test:control-room` (PG: `CR_DATABASE_URL=postgres://cr:crtest@127.0.0.1:5432/crsite`, empty DB), `npm audit`. Sandbox helpers: cr/scripts/session14-tools/ (matrix.sh resumable, run-mutation.sh, build-e2e.sh). A sandbox call stops at 300 s.

---

## NOT VERIFIED (session 29)
Docker, AzuraCast, Liquidsoap routing, Piper, Supabase, a CDN, a real PA or venue, and image optimisation against a real public AzuraCast host. The 15 December 2026 Next.js security patch was not yet published.
