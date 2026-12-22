# HISTORY: older HANDOFF blocks (sessions 2-13; superseded, results NOT fresh)

Moved out of HANDOFF.md in session 16. Read only for background.

# HISTORY: session 13 block (superseded)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist, NOT adopted. Nothing has run on AzuraCast. SIMULATED stays the default. Zip uploaded: ...-s12-wip.zip, SHA-256 331d2e95...5712a62.

## Environment (session 13)
`docker info`: client and server 29.10.1 after `dockerd &`. `docker pull hello-world` and `ghcr.io/azuracast/azuracast:0.23.7`: both 403 ("agent proxy: no rule or network setting allows this host"). No AzuraCast, no runbook, no Docker build, no nginx in a container. Installed: nginx 1.24.0 (apt), Liquidsoap 2.4.5, icecast2, ffmpeg, PostgreSQL 16 (role cr/crtest), `npm ci` in both (0 vulnerabilities). Both apps built.

## DONE and RUN in session 13
- Item 5: NEW `cr/scripts/proxy-test.mjs` (`npm run test:proxy` in cr, after building both apps): apt nginx 1.24.0 in front of real cr, real website and a spy upstream, config generated from `deploy/nginx/*.conf`. **24/24 passed.** REAL DEFECT FOUND AND FIXED: the session 12 `block-methods.conf` failed `nginx -t` (add_header not allowed in a server-level `if`); now `error_page 405 @method_not_allowed` + named location. Docker `proxy` service and `nginx:1.27-alpine` NOT run. Docs: cr/docs/DEPLOY.md (proxy section), website README (Reverse proxy section).
- Item 6 docs (written, not otherwise tested): both `.env.example`s, `.env.docker.example`, `docker-compose.yml` (REQUEST_CONTACT_RETENTION_DAYS passed through; `docker compose --profile proxy config` accepted), both READMEs, cr/docs/WEBSITE.md (new content fields, text formats, retention, /content page), NEW college-radio/docs/HLS_AND_CDN.md. Removed the demo-content variable and the fonts mock from docs and test commands (grep clean; only history wording remains). HLS in AzuraCast 0.23.7: the exact 0.23.7 UI label and public .m3u8 URL could NOT be confirmed from official docs (only a 2022 maintainer comment: enable on the "AutoDJ" tab of the station profile, customise under "Broadcasting > HLS Streams"; 0.17 issue reports show playlist `live.m3u8`); the doc says so and tells the operator to copy the URL, not construct it. AzuraCast HLS NOT run (only an ffmpeg mock).
- Item 7 PARTIAL (cr only): (a) content validation removed in `cr/src/lib/content.ts` -> `test:website` failed ("FAIL: podcast url must be http(s)"); (b) nonce removed from `cr/src/lib/csp.ts` -> `test:csp` failed (5 of 8 checks, no nonce, 10 script tags untagged, script-src-elem violations); (c) retention sweep disabled (`days >= 0` returns 0) -> `test:website` failed ("FAIL: sweep at day 31 erases"). All three source files were RESTORED from backup before zipping (no MUTATION marker left in src). The RESTORED runs have NOT been re-run yet.

## NOT DONE
- Item 7 website side: nonce removed (`college-radio/src/lib/csp.ts`), `nowPlayingCache` TTL ignored, `siteContent` TTL ignored (each fails a `test:site` check if the tests are as described; unproven). Run `npm run test:site` (about 4 min, builds its own copy) with each mutation, restore, show passing. Note `test:website` stops at the FIRST failing check, so run one mutation at a time.
- Show the restored cr runs passing (`test:website`, `test:csp`).
- Item 8: full matrix on SQLite AND PostgreSQL (session 10 list: smoke, backend, worker, crossproc, admin, e2e, website, health, security, fuzz, each also :pg; parity; typecheck; build; routing; control-port) plus test:csp, test:csp:pg, test:site, test:control-room (both DBs), test:hostile + canary, test:proxy. The website's own `npm test`, lint, test:http, audit. The `.next` in the working tree is from the mutated build: REBUILD cr first.
- Final report (environment, changelog, findings, commands, VERIFIED/UNVERIFIED table, open decisions, summary) and final zip.

## Security findings (status now)
7 (CSP did not restrict scripts): FIXED on both apps, verified in Chromium in session 12; cr nonce mutation now proves the test notices. 9 (contact retention): sweep + erase button; test:website covers it and the "sweep disabled" mutation fails it (done). 3 (TRACE/TRACK): MITIGATED and TESTED with apt nginx (24 checks); direct TRACE still 500 (framework limit); Docker proxy service untested. Config defect found by the test (see above).

## Decisions taken (keep)
Retention erases contact and requester name, keeps song and status; slots from a validated text field in shows; website read key separate from requests key; page CSP allows https: for media and unsafe-inline for styles only; root loading.tsx removed so unknown ids give a real 404; nginx example uses a method whitelist.

## Commands added
cr: `npm run test:proxy` (needs `npm run build` in cr AND college-radio, nginx on PATH). Setup: `apt-get install icecast2 nginx curl ffmpeg`, Liquidsoap 2.4.5 noble .deb, `pg_ctlcluster 16 main start`, `CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'`, `PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright`.

---
# HISTORY: session 12 block (superseded by session 13 above; item 5 test and docs are now DONE, see session 13)

Session 11 block and session 10 block below are history. Pins unchanged (AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19); AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist, NOT adopted. Nothing has run on AzuraCast. SIMULATED stays the default.

## Environment found (session 12)
`docker info`: client 29.10.1, daemon starts with `dockerd &`. `docker pull hello-world`, `ghcr.io/azuracast/azuracast:0.23.7`, `azuracast/azuracast:0.23.7`: ALL refused (403, "agent proxy: no rule or network setting allows this host"). So no AzuraCast, no runbook, no Docker build, no nginx in a container. Installed via apt/GitHub: Liquidsoap 2.4.5, icecast2, nginx 1.24.0, PostgreSQL 16 (role cr/crtest), Playwright at /opt/npm-tools.

## DONE and RUN this session (fresh, SQLite unless stated)
- Item 1 website: `npm test`, lint, build OK; test:http 48/48; test:hostile 64/64; canary 3/3 (canary run BEFORE the next.config change below: re-run). Fixes: (a) removed `src/app/loading.tsx`: its Suspense boundary sent HTTP 200 before `notFound()`, so unknown /shows|/rjs|/podcasts ids answered 200 (real bug, now 404); (b) `next.config.mjs`: fixed CSP `default-src 'none'; frame-ancestors 'none'` for `/_next/image` (middleware skips it); (c) hostile.test.mjs leak scan ignores the caller's own path reflected in the 404 RSC payload.
- Item 2 NEW `college-radio/scripts/site.e2e.mjs` (`npm run test:site`, about 4 min, own build in .next-e2e, fixed ports from SITE_E2E_BASE=5900): 77 checks passed on first full run. Mocks: AzuraCast, Control Room (separate read and requests keys), ffmpeg HLS (MP3 in MPEG-TS) + Icecast-like MP3. Covers now-playing cache (20 parallel = 1 upstream call, new call after TTL, stale then 502, default 8 s + 30 s windows, UI "not a live broadcast" text), content source/banners (1 call per period, stale banner, sample banner, recovery, unset = sample, real 404s), nonce CSP (header, nonce on every script tag of 9 pages, zero violations and console errors on 7 pages, tabs/podcast filter/request form work, injected inline script and handler blocked, control with real nonce runs), HLS (plays via hls.js, currentTime advances, Icecast not requested, short 503 outage reconnects, permanent 503 falls back to Icecast). Harness note: `networkidle` stalls on /listen while now-playing fails, so pages use `go()` (load + best-effort idle).
- Item 3 cr CSP: NEW `cr/src/lib/csp.ts` (buildCsp, FIXED_CSP), `cr/src/middleware.ts` (nonce for pages, redirects carry FIXED_CSP, /api/* unchanged logic), root layout `dynamic = "force-dynamic"`, `next.config.mjs` (static page CSP removed, fixed CSP kept for /api/*). NEW `cr/scripts/csp-browser.mjs` (`npm run test:csp`, `test:csp:pg` needs an empty database): 25 checks pass on SQLite AND PostgreSQL (login, dashboard, announcements, library, tts, schedule, requests, content, monitoring, logs; creating a show; injection blocked). `test:smoke` 20 and `test:security` 64 pass after the change (first attempt failed because the fixed API CSP had dropped object-src/form-action; fixed).
- Item 4 `college-radio/scripts/control-room.e2e.mjs` extended: 22 checks pass on SQLite and on PostgreSQL (empty DB, 14 tables). Real control room + real website, CONTROL_ROOM_READ_KEY = WEBSITE_READ_TOKEN: read key reads /content, requests key cannot, read key cannot post; admin creates RJ and show on /content, site shows them (text, two slots, schedule tab), Hide -> 404, Publish -> back, control room killed -> stale banner and last data still served; no key in logs.

## WRITTEN, NOT RUN
- Item 5: `cr/deploy/nginx/block-methods.conf` (whitelist GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS, else 405 + Allow), `cr/deploy/nginx/control-room.conf`, optional `proxy` service (profile `proxy`) in `cr/docker-compose.yml`, `deploy` added to `.dockerignore`. NOT yet tested with nginx (apt nginx 1.24.0 is installed in the sandbox), NOT yet in DEPLOY.md, NOT in docker-compose.azuracast.yml (not needed: it only extends app/worker), website README not updated.

## NOT STARTED
Item 5 test script (`scripts/proxy-test.sh`: nginx in front of real cr and website; TRACE/TRACK direct = 500, via nginx = 405 and never reaches the app; normal methods and Host preserved) and DEPLOY.md text (state which was run: apt nginx, not Docker). Item 6 (docs, .env.example entries for CONTROL_ROOM_READ_KEY, NOWPLAYING_CACHE_SECONDS, NOWPLAYING_STALE_SECONDS, AZURACAST_INTERNAL_URL, CONTENT_CACHE_SECONDS, CONTENT_STALE_SECONDS, NEXT_PUBLIC_RADIO_HLS_URL, REQUEST_CONTACT_RETENTION_DAYS; remove (old demo-content variable, removed) and (old fonts-mock variable) from docs and test commands; HLS-in-AzuraCast-0.23.7 doc after checking the AzuraCast docs, CDN section, say HLS was not run on AzuraCast; docs/WEBSITE.md new content fields). Item 7 mutation checks (retention sweep off, nonce removed, cache TTL ignored, content validation removed; each must fail a test). Item 8 full matrix on both databases + this block's final version. Final report and zip.

## Security findings (status now)
7 (CSP did not restrict scripts): FIXED on both apps, nonce + strict-dynamic, verified in Chromium (style-src keeps unsafe-inline by decision). 9 (contact retention): code from session 11 (sweep + erase button) tested by cr test:website 98 only; the "retention sweep disabled" mutation check is still TO DO. 3 (TRACE/TRACK): mitigation written, NOT yet tested. New: unknown-id 404s were 200 (fixed, see item 1).

## Decisions taken (keep)
Retention erases contact and requester name, keeps song and status; slots from a validated text field in shows; website read key separate from its requests key; page CSP allows https: for media and unsafe-inline for styles only; removed root loading.tsx (trade-off: no loading skeleton on slow content, upstream timeout 4 s); proxy example uses a method whitelist rather than only TRACE/TRACK.

## Commands added
website: `PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:site`; cr: `npm run test:csp`, `npm run test:csp:pg`. Two-app: `npm run build` in BOTH projects first; PG: `CR_DATABASE_URL=postgres://cr:crtest@127.0.0.1:5432/crsite` (empty DB each time).

---
# HANDOFF: session 11 (INTERRUPTED, WORK IN PROGRESS; read this block first)

Session 10 block below is the last COMPLETE state. This block lists what changed after it and what was actually run. Nothing here has run on AzuraCast; SIMULATED stays the default. Pins unchanged (AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19); AzuraCast 0.24.1 and Liquidsoap 2.4.6/2.4.7 exist and were NOT adopted.

## Environment found
- `docker info`: client present; the daemon can be started here (`dockerd`), server 29.10.1.
- `docker pull hello-world`: FAILED, registry blocked by the sandbox proxy (403). Same for ghcr.io/azuracast and docker.io/azuracast. So: no image pulled, AzuraCast not run, Dockerfile/compose not built, nginx TRACE config not tested in a container.
- The uploaded zip was named `...-s10.zip` (SHA-256 e16941df...d94ea) and already contained a session 10 block, not the s9-final described in the task.

## Done and RUN (fresh)
- Fonts: Bricolage Grotesque + Figtree self-hosted in `college-radio/src/fonts` (OFL licences included), `next/font/local`; `npm run build` succeeded offline with no mock. (The mock workaround is still mentioned in older HANDOFF blocks and test commands as history.)
- cr: migration 006 (extra content columns), `src/lib/contentFormat.ts`, validation in `content.ts`, extended `/api/website/content`, operator page `/content` (admin), song-request retention (`REQUEST_CONTACT_RETENTION_DAYS`, default 30, 0 = keep; sweep in worker + throttled in requests API; `DELETE /api/requests/:id` "Erase contact" + UI button). `test:parity` ok (6 migrations); `test:website` 98 checks on SQLite and PostgreSQL, passing. typecheck + build ok.

## Written but NOT TESTED
- college-radio data layer `src/lib/siteContent.ts` (Control Room read, 60 s cache, stale window, labelled sample fallback; new env `CONTROL_ROOM_READ_KEY`), pages converted to server-rendered, `DemoBanner` now reports the content source. Typecheck + build ok only.
- `/api/now-playing` server cache (`src/lib/nowPlayingCache.ts`, 8 s default). Typecheck + build only.
- HLS in `PlayerProvider` (hls.js, native on Safari, fallback to Icecast, `NEXT_PUBLIC_RADIO_HLS_URL`). Never played in a browser. The planned Playwright test with an ffmpeg HLS stream was NOT written.
- Nonce CSP middleware for the website (`src/middleware.ts`, `src/lib/csp.ts`). Never loaded in a browser. Control room CSP: NOT started.
- Existing website tests (`npm test`, test:http, test:hostile, test:control-room) were NOT re-run after these changes; `test:http` expects `/shows/night-shift` etc. and may need updating.
- NOT started: TRACE/TRACK proxy config + docs, HLS/CDN docs, DEPLOY/WEBSITE/README updates, `.env.example` entries (CONTROL_ROOM_READ_KEY, NOWPLAYING_*, CONTENT_*, NEXT_PUBLIC_RADIO_HLS_URL; (old demo-content variable, removed) was removed from config), full matrix.

---
# HANDOFF: state after session 10 (COMPLETE; read this block first)

Session 9 block follows as HISTORY (then sessions 1-8). Anything marked "fresh" here was run in session 10 on the code in this zip.

## 0. Environment capabilities found (decides Part A)
| Check | Result |
|---|---|
| `docker info` | `docker: command not found` (no Docker, no podman/nerdctl) |
| `docker pull hello-world` | not possible (no Docker). Network allowlist also excludes Docker Hub and ghcr.io (allowed: npm, PyPI, GitHub, Ubuntu apt, crates) |
| Run the AzuraCast image | not possible (no Docker, no image registry) |
Linux VM (Ubuntu 24.04, root), Node 22.23.5, ffmpeg. Installed this session: Liquidsoap 2.4.5 (official noble .deb), Icecast 2.4.4, PostgreSQL 16.
**Consequence: Part A (real deployment on Docker/AzuraCast) is UNVERIFIED in full.** Nothing has run on AzuraCast, no image was built, `docker compose up` was never run. SIMULATED stays the default; the banner states were not changed.

## 1. Pins (FINAL)
AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer versions exist (AzuraCast 0.24.1, Liquidsoap 2.4.6 / 2.4.7): NOT switched.

## 2. Changelog (session 10)
cr/:
- NEW `docs/FIRST_DEPLOY_RUNBOOK.md`: copy-paste checklist for the person deploying, stages 1-4 (compose, AzuraCast 0.23.7 + routing script, measurements, control-port exposure), expected output and pass/fail per test, record sheet. Every step UNVERIFIED.
- `liquidsoap/cr-routing.liq` (finding 4, script part): constant-time token compare (sum of byte differences over the whole expected token; Liquidsoap has no bitwise operators); failure lock: 20 failed attempts within 60 s -> HTTP 429 for every request for 30 s (fail closed, global because the request has no client address); env `CR_AUTH_FAIL_MAX` (0 = off), `CR_AUTH_WINDOW_SEC`, `CR_AUTH_LOCK_SEC`. Valid requests never count.
- `src/lib/adapters/announcement.ts`: HTTP 429 now gives a clear message ("locked after too many failed attempts"); item still not accepted. Only source change in the app.
- `scripts/control-port-test.ts`: 52 -> 65 checks (compare: one-byte-wrong at three positions, non-ASCII, very long value; lock: 40 valid calls do not lock, failures 1-19 give 401, 20th starts the lock, 429 even with the right token, announce sent while locked queues nothing, recovery, Liquidsoap still running; informational interleaved timing). Main instance runs with the lock limit raised, a second instance tests the lock. `scripts/backend.ts`: 15 -> 16 (429 case).
- NEW `scripts/mount-probe.mjs`: records a stream with ffmpeg, prints RMS and which test tones (440/220/1000 Hz) are present per window. NEW `scripts/verify-control-port.sh`: checks every host address, published container ports, and (with `--from-app`) the app container's view of the port.
- NEW `docker-compose.azuracast.yml`: overlay putting app/worker on a private `--internal` network `cr_control` shared with AzuraCast `web` (alias `azuracast-control`). UNVERIFIED. `docs/LIQUIDSOAP.md`, `docs/DEPLOY.md` updated.
- Dockerfile and docker-compose.yml: reviewed line by line (stage ownership, nested volumes, healthchecks, migration lock `pg_advisory_xact_lock`, upload modes 0644/dirs 0755 readable by Liquidsoap, tsx in dependencies, `.dockerignore` excludes compose files). **No change**: no defect found by reading; nothing could be built. Not evidence that it builds.
college-radio/: no change.

## 3. Findings from experiments this session (real Liquidsoap 2.4.5, standalone)
- The harbor HTTP request record has NO client address (fields: body, data, headers, http_version, method, path, query). A source-IP allowlist or per-client limit is impossible in the script.
- `settings.harbor.bind_addrs` is global and read when the harbor starts: set-then-restore around `harbor.http.register` has no effect (control port still on 127.0.0.1 and 127.0.0.2); set-and-keep moves the DJ port as well. **The control port cannot be bound to one address from the script.** Evidence in the session transcript, summarized in docs/LIQUIDSOAP.md.
- Mount measurement (standalone, live 220 Hz source over the harbor): normal announcement lowered the live signal from -25.0 to about -39 dB (-14 dB = 20% amplitude); forced removed it; live returned about 1 s after each; announcement audible 3-4 s after trigger (stream buffering); item status "completed" for both.
- The pasted text that runbook T2.6 generates (sed on the script + route + PA output) passes `liquidsoap --check` on 2.4.5.
- Timing of the compare: interleaved 300 requests each, wrong first byte vs wrong last byte, median ratio 0.99 (twice). Not a timing proof (about 38 ms per request, microsecond differences invisible). A first, non-interleaved measurement showed a 1.6x gap that was an ordering artefact: do not trust sequential timing samples.

## 4. Commands
As in the session 9 block (section 5 there), plus: `npm run test:control-port` (65 checks), `node scripts/mount-probe.mjs <url> --seconds 30 --win 1`, `bash scripts/verify-control-port.sh [--allow ADDR] [--from-app "docker compose exec -T app"]`. Setup this session: `curl -L -o liq.deb https://github.com/savonet/liquidsoap/releases/download/v2.4.5/liquidsoap_2.4.5-ubuntu-noble-ocaml4.14.2-2_amd64.deb; apt-get install ./liq.deb icecast2 curl postgresql; pg_ctlcluster 16 main start`; college-radio browser test with PostgreSQL needs an empty database: `CR_DATABASE_URL=postgres://cr:crtest@127.0.0.1:5432/crsite`.

## 5. Fresh verification (session 10; Ubuntu 24.04, Node 22.23.5, Next 15.5.29, Liquidsoap 2.4.5, Icecast 2.4.4, PostgreSQL 16)
cr/: `npm ci` ok, typecheck, parity (5 migrations, 13 tables), build clean.
| Test | SQLite | PostgreSQL |
|---|---|---|
| smoke | 20 | 20 |
| backend | 16 | 16 |
| worker | 24 | 24 |
| crossproc | 16 | 16 |
| admin | 20 | 20 |
| e2e | 46 | 46 |
| website | 71 | 71 |
| health | 6 | 8 |
| security | 64 | 64 |
| fuzz | OK, 17,819 requests, 0 x 5xx | OK, 17,819 requests, 0 x 5xx |
Also: test:routing (18 checks), test:routing:azuracast (harness, NOT AzuraCast), test:control-port (65) all passed.
Mutation checks (new tests detect bugs): lock disabled by default -> 2 failures; compare always true -> every 401 check fails; both restored.
college-radio (no change): npm test, lint, build (mocked fonts), npm audit 0 vulnerabilities, test:http 48, test:hostile 64, canary 3, test:control-room 8 (SQLite) and 8 (PostgreSQL, 14 tables / 5 migrations confirmed populated).

## 6. Security findings (status after session 10)
| # | Severity | Finding | Status |
|---|---|---|---|
| 4 | Low (Medium if 8099 turns out to be published, see 13) | Liquidsoap control port binds 0.0.0.0, plain HTTP | **PARTLY MITIGATED.** Script: constant-time compare + failure lock, VERIFIED on standalone 2.4.5 only. Bind: proven NOT fixable from the script. Network enforcement (overlay + verifier + runbook stage 4): written, **UNVERIFIED** |
| 12 | Low | **NEW** The failure lock is global and fails closed: anyone who can reach the port can keep announcements failing (DoS of the announcement path, not of the stream) | OPEN by design; the network restriction is the control. `CR_AUTH_FAIL_MAX=0` turns it off |
| 13 | Unknown until run | **NEW (unverified)** docs said AzuraCast's compose maps Icecast ports 8000-8499; if the whole range is published, 8099 is published to the host | UNVERIFIED. First check in runbook T2.5/stage 4; mitigation: use a port outside the range |
| 14 | Medium if the station is public | **NEW (unverified)** `/pa` protection (Icecast htpasswd) only tested on Icecast 2.4.4; AzuraCast bundles Icecast-KH. If it ignores the block the PA mount is public on the station's port | UNVERIFIED. Runbook T2.7; do not use `/pa` on a real station until it passes |
Findings 1-3, 5-11: unchanged from session 9 (3, 5-9 OPEN, 10-11 info/accepted, 1-2 fixed).

## 7. VERIFIED vs UNVERIFIED
| Item | Version | State |
|---|---|---|
| cr and website test matrices, both databases | Node 22.23.5, Next 15.5.29 | VERIFIED (fresh) |
| cr-routing.liq routing, hardening, hostile control port | Liquidsoap 2.4.5 + Icecast 2.4.4, standalone | VERIFIED |
| Routing composed with AzuraCast 0.23.7's runtime library | harness only | VERIFIED as harness, NOT AzuraCast |
| mount-probe, verify-control-port.sh (detection of 0.0.0.0 listener) | standalone Liquidsoap 2.4.5 | VERIFIED standalone |
| Docker build, compose up, healthchecks, volume ownership, restart, backup/restore | - | **UNVERIFIED** |
| AzuraCast 0.23.7 install, generated config, admin raw-config option, real DJ, ducking/forced/restore/PA_ONLY/completion/refusal on real mounts, ANNOUNCEMENT_BACKEND=liquidsoap from the UI | - | **UNVERIFIED** |
| Control port unreachable from other interfaces/hosts, compose overlay | - | **UNVERIFIED** |
| `/pa` auth on Icecast-KH, TLS proxy, Piper, Supabase, real public website vs real station | - | **UNVERIFIED** |

## 8. Next steps
1. A machine with Docker and registry access: follow docs/FIRST_DEPLOY_RUNBOOK.md, fill the record sheet, send it back with logs. Fix what fails (Dockerfile, compose, script) and re-run `test:routing` + `test:control-port` after any script change.
2. Decide findings 12-14 and the older open decisions.
3. Re-run the whole matrix after any change.

## 9. Open decisions (defaults in force)
Failure lock numbers (20 failures / 60 s / 30 s lock, global, fail closed); overlay design (private internal network + alias) over joining AzuraCast's default network; `/pa` protection if Icecast-KH ignores htpasswd; port 8099 vs a port outside AzuraCast's published range; plus session 9's list (scheduled forced entries not re-checked at fire time, website limits, framing refused, shows/RJs/podcasts hard-coded, Piper not in image, /api/health public, contact-data retention, TRACE and image-redirect framework limits).

---
# HISTORY: session 9 block below (superseded by session 10 above; results below are NOT fresh)

# HANDOFF: state after session 9 (COMPLETE; read this block first)

Sessions 1-8 are kept below as HISTORY. Anything marked "fresh" in this block was run in session 9 on the code in this zip. Results in older blocks are historical and may predate later code changes.

## 1. What this is
Two Next.js apps that live side by side (this zip has both):
- `cr/` = **Control Room**: operator console for an AzuraCast-based college radio station. Operators trigger or schedule short announcements (normal ducks the live signal to 20%, forced replaces it), manage an announcement library (upload, TTS preview), moderate song requests, and read an audit log. Roles: admin, operator, rj. SQLite (Node built-in `node:sqlite`) or PostgreSQL. A worker (embedded, external or off) dispatches queue and schedule entries. Announcement backends: `simulated` (DEFAULT) and `liquidsoap` (HTTP control port, plain HTTP + `x-cr-token`; script in `liquidsoap/cr-routing.liq`). Public website endpoints: `/api/website/*` (bearer tokens, server-to-server). `/api/health` is public.
- `college-radio/` = **public website**: shows, RJs, podcasts (hard-coded sample data), schedule, live player, song-request form. Without `CONTROL_ROOM_API_URL` it stores requests in a local DEMO file (`data/requests.json`); with it, it forwards requests to the Control Room (`<control room>/api/website/public/song-requests`, bearer = `WEBSITE_REQUESTS_TOKEN`).

## 2. Pins (FINAL, do not change or debate)
AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 (15.5.29 installed) / React 19. Newer versions exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT switched.
Never claim "broadcast" or "tested on AzuraCast": **nothing has run on AzuraCast, no Docker image was built, `docker compose up` was never run.** SIMULATED is the default. `test:routing:azuracast` runs a harness on standalone Liquidsoap 2.4.5; it is not AzuraCast.

## 3. Implementation status
All planned features are written. The remaining work is deployment verification on a real station (section 12). Defaults in force: website limits 3 per visitor (needs TRUST_PROXY=true) and 60 total per 10 min; both sites refuse framing; website shows/RJs/podcasts stay hard-coded (not wired to the Control Room read endpoint); forced = admin + operator, scheduling = admin only; lockout 5 failures, 30 s doubling to 15 min.

## 4. Source changes in session 9
cr/:
- `src/lib/wav.ts`: bounds check so a WAV with a cut-off `fmt ` chunk no longer throws (it made `POST /api/announcements` answer 500).
- NEW `scripts/fuzz.ts` + npm `test:fuzz`, `test:fuzz:pg`: ~17,800 hostile requests to every API route as admin/operator/rj/anonymous on a throwaway DB; fails on any 5xx, hang, internal detail in a reply, error in the server log, or dead server. Clears rate limits every chunk so the code behind 429s is reached. Does NOT send TRACE (see finding 3).
- `docs/DEPLOY.md`: proxy hardening section (block TRACE/TRACK; do not publish 8099).
college-radio/:
- NEW `scripts/hostile.test.mjs` + npm `test:hostile`, `test:hostile:canary` (section 7). README section added.
- No application source change. (A middleware to stop TRACE was tried and removed: Next fails the same way inside middleware.)

## 5. Commands
Setup (Ubuntu 24.04): `apt-get update`; Liquidsoap 2.4.5 noble .deb from the GitHub release (`liquidsoap_2.4.5-ubuntu-noble-ocaml4.14.2-2_amd64.deb`, `apt-get install ./x.deb`); `apt-get install icecast2 ffmpeg curl postgresql`; `pg_ctlcluster 16 main start` (it may be down again later: check `pg_lsclusters`); `su postgres -c "psql -c \"CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'\""`. Use `pkill -f "[n]ext-server"`, never `pkill -f "next start"`.
```
cr/:  npm ci; npm run typecheck; npm run test:parity; npm run build
      npm run test:{smoke,backend,worker,crossproc,admin,e2e,website,health,security,fuzz}   # each also :pg
      npm run test:routing; npm run test:routing:azuracast; npm run test:control-port
college-radio/:  npm ci; npm test; npm run lint
      npm run build
      npm run test:http; npm run test:hostile
      npm run test:hostile:canary
      PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:control-room      # needs ../cr built; PG: CR_DATABASE_URL=<empty database>
      npm audit
```
Reproduction dependencies that are NOT in the zip: (a) fonts mock: the sandbox cannot reach Google Fonts, so `/tmp/mock/fonts.js` was `module.exports = new Proxy({}, { get: (_, k) => typeof k === "string" ? "@font-face { font-family: 'Mock'; font-style: normal; font-weight: 100 900; font-display: swap; src: local('Arial'); unicode-range: U+0000-00FF; }" : undefined, has: () => true });` (keep it OUTSIDE the project); with internet access no mock is needed. (b) Playwright + Chromium (sandbox: `/opt/npm-tools/node_modules/playwright`, browsers in `/opt/pw-browsers`). (c) Liquidsoap .deb, Icecast, ffmpeg, PostgreSQL as above.

## 6. Fresh verification (session 9, current code; Ubuntu 24.04, Node 22.23.5, Next 15.5.29, Liquidsoap 2.4.5, Icecast 2.4.4, PostgreSQL 16)
cr/: `npm ci` (0 vulnerabilities), typecheck, parity (5 migrations, 13 tables), build all clean.
| Test | SQLite | PostgreSQL |
|---|---|---|
| smoke | 20 | 20 |
| backend | 15 | 15 |
| worker | 24 | 24 |
| crossproc | 16 | 16 |
| admin | 20 | 20 |
| e2e | 46 | 46 |
| website | 71 | 71 |
| health | 6 | 8 |
| security | 64 | 64 |
| fuzz | OK, 17,819 requests, 0 x 5xx | OK, 17,819 requests, 0 x 5xx |
All passed, 0 failures. Also passed: test:routing, test:routing:azuracast (harness), test:control-port (52 checks, real Liquidsoap 2.4.5 standalone).
college-radio/ (final code): npm test, lint, build (mocked fonts), test:http 48, test:hostile 64 (2,138 raw requests), test:hostile:canary 3, test:control-room 8 (SQLite) and 8 (PostgreSQL), npm audit 0 vulnerabilities.
Mutation checks (do the tests really detect bugs?): reverting the NUL / huge-id / non-multipart fixes made 4 of 64 security checks fail; reverting the wav.ts fix made the fuzz report two 500s plus a stack in the log; both restored and passing. The hostile suite found three real behaviours on first run (findings 3, 5, 6).
Process notes: the first fuzz harness wrongly revoked its own admin session via POST /api/auth/logout (uploads then got 401 and never reached the code); fixed and guarded by a probe. PostgreSQL stopped by itself after the matrix; restarted with `pg_ctlcluster 16 main start` and the two-app PG test re-run (passed).

## 7. Website hostile pass (`scripts/hostile.test.mjs`)
Starts real `next start` servers (demo mode, forwarding mode to a local mock Control Room, TRUST_PROXY and limit variants, an image-allowed variant with local mock upstreams). Local only, secrets never printed. Covers: A song-request fields (~680 hostile values per mode x 2 modes, odd bodies, 5000/5001-byte boundary, content types, prototype pollution; stored and forwarded records checked for known keys / clean text / length); B Host and X-Forwarded-Host poisoning of pages, sitemap, robots, metadata (13 variants x 11 pages); C 34 redirect-manipulation paths; D 61 traversal and sensitive-file paths plus Range abuse and source-map check (a sentinel file in the project root must never be returned); E 33 `/_next/image` abuse cases in two configurations plus a mock upstream (control image, redirect, HTML/SVG, never-ending); F 66 method/path combinations, override headers/params; protocol abuse (20 KB header, 3000 headers, CL+TE smuggling shape, duplicate Content-Length, CRLF in target, 40 stalled half-sent requests, 200 parallel); limits (3 per visitor, total limit under 40 parallel made-up addresses, honeypot, odd X-Forwarded-For); framing and nosniff on 12 response kinds; G secret exposure (names, runtime token, long hex strings in 35 client files; HTML/RSC of a forwarding server; client components; `server-only` import); canary: a copy rebuilt with canary secrets, searched in client bundle and prerendered output (not found).
Result: 64 checks passed, 2,138 raw requests, 0 responses of 500 or more except the known TRACE case; canary 3/3.

## 8. Security findings
| # | Severity | Finding | Status |
|---|---|---|---|
| 1 | Low | Crafted WAV (cut-off `fmt ` chunk) gave 500 on upload (library managers only) | FIXED, covered by fuzz |
| 2 | Low | NUL bytes, ids over int32, non-multipart uploads gave 500 | FIXED, now run and passing on both DBs |
| 3 | Low | **NEW** `TRACE` on any route of either app gives a generic 500 and logs a stack (Next 15.5.29 cannot build a Request for it; middleware cannot help). Nothing echoed or leaked, server unaffected. | OPEN (framework). Mitigation: block TRACE/TRACK at the reverse proxy (docs/DEPLOY.md). Not covered by the cr fuzz. |
| 4 | Low | Liquidsoap control port binds **0.0.0.0** (observed on real 2.4.5, reachable on the non-loopback address, 401 without token), no rate limit, token compare not constant-time, plain HTTP | OPEN. Needs network restriction (docs/LIQUIDSOAP.md, DEPLOY.md). Not fixable from the script: AzuraCast sets `harbor.bind_addrs` globally. |
| 5 | Low | **NEW** `next/image` on the website follows a redirect from the configured AzuraCast host to a non-configured address (verified with a local mock). Needs a hostile or compromised AzuraCast host; only the configured public origin is optimized; Next 15.5 has no switch. | OPEN, accepted risk |
| 6 | Info | **NEW** unknown show/RJ/podcast ids answer a clean 404 but Next logs an internal `NoFallbackError` + short stack each time (log flooding possible) | OPEN, framework log noise; rotate logs |
| 7 | Low | CSP on both apps does not restrict scripts (Next inline scripts) | OPEN |
| 8 | Low | Without TRUST_PROXY one client can use up the shared sign-in and song-request allowances | OPEN, documented |
| 9 | Low | Song-request contact details are never auto-deleted | OPEN |
| 10 | Info | Website sitemap/robots/metadata are built at BUILD time: without `NEXT_PUBLIC_SITE_URL` set before `npm run build` they use http://localhost:3000. Not poisonable via Host (tested). | Documented (website README) |
| 11 | Info | Website POST with Host and Origin both attacker-chosen is accepted (DNS-rebinding shape); the endpoint is public and unauthenticated, so it grants nothing | Accepted |
Fixed earlier (sessions 7-8, historical): login attempt slot / shared limit, 4 KB body cap, website rate-limit bypass, chunked 20 MB bodies, lost writes under parallel writes, cross-site text/plain POST, security headers, postcss advisories, Origin "null" 500, login CSRF, sign-out revocation, and others (see history blocks).

## 9. Not tested or deployed
AzuraCast 0.23.7 install and Liquidsoap config inside it; real audio, ducking, forced replace on a live stream; real DJ source and PA; Docker image build, `docker compose up`, volume ownership, container healthchecks, backup/restore through compose; HTTPS reverse proxy and secure cookies over real TLS; Piper TTS; Supabase; the real public website against a real station; TRACE behaviour behind a proxy; load beyond the tests above; multi-instance website rate limits (in-memory per process).

## 10. Next steps
1. On a machine with Docker and registry access: docs/DEPLOY.md "First deployment checks", then docs/LIQUIDSOAP.md on a NON-public station.
2. Put both apps behind HTTPS with TRACE/TRACK blocked; restrict port 8099 to the app host.
3. Set `NEXT_PUBLIC_SITE_URL` before building the website; set CONTROL_ROOM_API_URL/KEY and the matching `WEBSITE_REQUESTS_TOKEN`.
4. Decide on findings 5 and 7-9 (contact-data retention policy is the most relevant for real listeners).
5. Re-run the whole matrix after any change (section 5).

## 11. Open decisions (defaults in force)
Scheduled forced entries are not re-checked against the creator's role at fire time; website limits (3 / 60 per 10 min); framing refused; shows/RJs/podcasts hard-coded; Piper not in the Docker image; /api/health public (200 degraded without worker); contact-data retention undecided; whether to accept the TRACE and image-redirect framework limits or add a custom server later.

---
# HISTORY (older blocks; results below are NOT fresh)
# (HISTORICAL) session 8 block, superseded by session 9 above

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): not switched. Repeat this in the final report.
Nothing has run on AzuraCast. No Docker image built. SIMULATED is still the default.

## NEXT, in order
1. cr/: `npm run build`, then the WHOLE matrix plus test:security(:pg) and test:control-port. Needed because code changed after the last full matrix.
2. Finish step 5: re-run a fuzz of every API route on Postgres (expect 0 x 500); check which address port 8099 binds to; hostile pass on the website beyond test:http.
3. Final report and zip.

## Verification state
| What | State |
|---|---|
| cr full matrix incl. both routing tests (SQLite + PG) | All passed at session START, on the session 7 code, BEFORE this session's changes |
| test:security(:pg), 61 checks | Passed after the login/body/middleware fixes. Mutation check: fails when revocation or the attempt cap is removed |
| test:security, new "malformed input" checks | Written, NEVER RUN |
| Fuzz fixes (below) | typecheck only. NOT built, NOT run |
| test:website, e2e, health etc. after the middleware matcher change | NOT re-run |
| test:control-port, 52 checks (real Liquidsoap 2.4.5, standalone) | Passed |
| college-radio: npm test, tsc, build (mocked fonts), npm audit 0 | Passed |
| college-radio test:http, 48 checks (27 fail on the old code) | Passed |
| college-radio test:control-room, 8 checks (browser, both apps, SQLite + PG) | Passed, BEFORE the fuzz fixes |

## Changes this session
Control room:
- Login: per-account attempt slot is now taken before the shared limit (one account could use up everyone's 60/min).
- JSON bodies are read with a hard 4 KB cap; api/auth/login and api/website/* left out of the middleware matcher (Next buffered up to 10 MB first).
- Fuzz fixes: NUL in login/text fields gave 500 on PG (now 400); ids over int32 gave 500 (400); NUL in log filters (ignored); non-multipart upload gave 500 (400).
- New: scripts/security-test.ts (test:security, :pg), scripts/control-port-test.ts (test:control-port).
Website:
- Problems 1-7 fixed (new src/lib/requestGuard.ts), unknown show/RJ/podcast ids now 404, damaged demo store no longer overwritten, parallel rate-limit bypass closed, package-lock.json added, postcss override.
- New: scripts/http.test.mjs (test:http), scripts/control-room.e2e.mjs (test:control-room). .env.example, README, docs/SONG_REQUEST_API.md updated.

## Security findings
| Severity | Finding | Status |
|---|---|---|
| Medium | One attacked account could block all sign-ins | Fixed, tested |
| Medium | Website rate limit bypass (made-up X-Forwarded-For, parallel requests) | Fixed, tested |
| Medium | Website accepted 20 MB chunked bodies | Fixed, tested |
| Medium | Website lost accepted requests under parallel writes (data integrity) | Fixed, tested |
| Low | Control room buffered large login bodies | Fixed, tested |
| Low | Website: cross-site text/plain POST, no security headers | Fixed, tested |
| Low | postcss advisories in website dependencies | Fixed, audit 0 |
| Low | Malformed input gave 500 (generic message, no leak seen) | Fixed, NOT run |
| Low | Control port: no rate limit, token compare not constant-time; needs network restriction | Open |
| Low | CSP on both apps does not restrict scripts | Open |
| Low | Without TRUST_PROXY, one client can use up the shared sign-in / song-request allowance | Open, documented |
| Low | Song request contact details are never auto-deleted | Open |

## Run
Setup: apt-get update; install the Liquidsoap 2.4.5 noble .deb, icecast2 ffmpeg curl postgresql; pg_ctlcluster 16 main start; role cr/crtest superuser. Use `pkill -f "[n]ext-server"`.
cr/: npm ci; npm run typecheck; npm run test:parity; npm run build; npm run test:{smoke,backend,worker,crossproc,admin,e2e,website,health,security} (each also :pg); npm run test:routing; npm run test:routing:azuracast; npm run test:control-port
college-radio/: npm ci; npm test; npm run lint; npm run build; npm run test:http; npm run test:control-room (needs ../cr built, Playwright + Chromium)
Fonts blocked: set (removed: fonts are self-hosted since session 11, no mock needed) a temporary mock .js (module.exports maps each Google Fonts CSS URL to @font-face CSS).

## Decisions made this session (defaults, owner may change)
Website limits 3 per visitor and 60 total per 10 min; per-visitor only with TRUST_PROXY=true. Both sites refuse framing. Shows/RJs/podcasts on the website stay hard-coded (not wired to the control room).

---
# HANDOFF: state after session 7 (STOPPED BY OWNER during security work; read this block first)

Pins unchanged and final: AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): not switched.
The website now sits next to this folder as ../college-radio.

## Control room: security + contract fixes WRITTEN, FULL MATRIX NOT RUN SINCE
Fixed: Origin "null" gave 500; login CSRF; sign-out did not revoke a copied cookie; 40 parallel password guesses were all checked; audit log flood from a locked account; uploads over 10 MB gave 500 (api/announcements is now outside middleware); login body limit; CSP + HSTS; pages crashed on a forged cookie; website contract (/api/website/public/song-requests, `title`, `contact`, message 300); migration 005.
Seen working in a live attack run: all of the above EXCEPT the last login change.
Last login edit (throttle the "locked" audit line so it no longer eats everyone's sign-in allowance): present. NOT verified.
scripts/security-test.ts (test:security, :pg): NOT written. NEVER seen passing.
Passed after the fixes: typecheck, build, test:parity (5 migrations). NOT re-run: every other test, including website-test (new contract checks added, never run).

## Website (../college-radio): tested, NOT YET FIXED (source unchanged)
Passed: npm test, tsc, build (with mocked Google Fonts; the sandbox cannot reach them). Pages 200; .env and data/ not served; no API key in the client bundle.
Confirmed problems:
1. Integration: sending to the control room returned 502 (before the control room contract fix; not retested). Needs CONTROL_ROOM_API_URL=<control room>/api/website and CONTROL_ROOM_API_KEY=<WEBSITE_REQUESTS_TOKEN>.
2. Rate limit bypass with made-up X-Forwarded-For (60/60 accepted).
3. 20 MB chunked body accepted despite the 5 KB limit.
4. Accepted requests lost in the demo file store under parallel writes.
5. No security headers; X-Powered-By sent.
6. Cross-site text/plain POST accepted.
7. npm audit: 1 high, 1 moderate (postcss inside next); the control room fixes this with an overrides entry.
Minor: unknown show/RJ/podcast ids answer 200; shows/RJs/podcasts are still hard-coded (not wired to the read endpoint).

## Still open
Not reviewed live: Liquidsoap control port under attack, TTS with Piper. Nothing run on AzuraCast; Docker image never built. TRUST_PROXY=false means one shared sign-in limit (60/min), so anyone can block sign-ins. Song request contact details are never auto-deleted.

---
# HANDOFF: state after session 6 (items E and F finished; read this block first)

## Pins (unchanged, final)
AzuraCast 0.23.7 Docker, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT switched.

## State
All planned items A-F are written. Nothing has run on AzuraCast and no Docker image has been built.

Session 6 changes: website-test gives the backlog-cap server its own DB; PATCH /api/requests/[id] now requires `from` (fixes one operator silently overturning another); create-admin never seeds demo users (it did on a fresh DB, so production then refused to start); create-admin and worker load .env (scripts/load-env.ts, new dependency @next/env); standalone worker exits non-zero on unsafe config instead of retrying for ever; /api/health; Dockerfile, .dockerignore, docker-compose.yml, .env.docker.example, docs/DEPLOY.md, docs/WEBSITE.md; tsx moved to dependencies; test:health(:pg).

## Run
npm ci; pg_ctlcluster 16 main start; role cr/crtest superuser (see session 5 block)
npm run typecheck
npm run test:smoke | test:backend | test:worker | test:crossproc | test:admin   (each also :pg)
npm run test:parity
npm run build
npm run test:e2e | test:website | test:health   (each also :pg)
npm run test:routing | test:routing:azuracast   (needs Liquidsoap 2.4.5 + Icecast; :azuracast needs internet)

## VERIFIED (Ubuntu 24.04, Node 22.23.5, Next 15.5.29, React 19.3.1, Postgres 16.15, Liquidsoap 2.4.5, Icecast 2.4.4)
typecheck, build, parity (4 migrations); on SQLite AND Postgres: smoke 20, backend 15, worker 24, crossproc 16, admin 20, e2e 46, website 67, health 6 (SQLite) / 8 (PG); routing and routing:azuracast harness pass; npm audit 0. `docker compose config` (v5.8.1) accepts the file and refuses missing secrets. Dockerfile file set rehearsed in plain directories (npm ci --omit=dev, next start, worker, create-admin, sign-in). pg_dump/pg_restore flags round-tripped on local Postgres.

## UNVERIFIED (needs Docker with registry access / real station)
Docker image build; `docker compose up`; volume ownership; container healthchecks; DEPLOY.md backup/restore commands through compose; AzuraCast 0.23.7 install, audio volume and network wiring, icecast-kh PA auth, HLS, real DJ source, real PA; HTTPS reverse proxy; Piper; Supabase; the real public website.
(One `docker pull ghcr.io/azuracast/azuracast:0.23.7` this session: refused by the agent proxy.)

## To do next
On a machine with Docker: docs/DEPLOY.md "First deployment checks", then docs/LIQUIDSOAP.md on a non-public station.

## Open decisions (defaults in force)
1. Scheduled forced entries are not re-checked against the creator's role at fire time.
2. Forced replaces everything on air, normal ducks live to 20%; forced = admin + operator; scheduling = admin only.
3. Worker: schedule >300 s late = missed; pending >300 s expires; unacknowledged claim <300 s re-sent once.
4. Lockout 5 failures, 30 s doubling to 15 min (a known username can be locked by someone else).
5. /api/health is public and answers 200 "degraded" when no worker runs (503 with ?require=worker).
6. Website feed schedule = future web-audible announcements only, not a programme grid; limits 60/min, 30/min per source, 5/10 min per clientId, 200 pending (soft).
7. Piper is not in the Docker image. postcss override stays.

---
# (Session 5 handoff, kept for history; its to-do list is superseded)

# HANDOFF: state after session 5 (STOPPED BY OWNER during item E; read this block first)

## Pins (unchanged, final)
AzuraCast 0.23.7 Docker, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT switched. Repeat in the final report.

## Environment (session 5)
Docker: not preinstalled; `apt-get install docker.io` works, dockerd starts, but ghcr.io does not resolve (DNS) so `docker pull ghcr.io/azuracast/azuracast:0.23.7` fails. All AzuraCast items UNVERIFIED. Setup: `apt-get update` first, then `apt-get install -y ./liquidsoap_2.4.5-ubuntu-noble-ocaml4.14.2-2_amd64.deb icecast2 ffmpeg curl postgresql`, `npm ci`, `pg_ctlcluster 16 main start`, role cr/crtest superuser. Use `pkill -f "[n]ext-server"`.

## Item C: DONE and verified (SQLite + Postgres)
Dispatch audit lines run (worker test now 24 checks). Fixed SQLite first-open race in src/lib/db.ts (busy_timeout before WAL, retry). README: "Production accounts and HTTPS" section; .env.example CR_ADMIN_TOOL warning.

## Item D: DONE and verified
Next 15.5.29 / React 19; async params in all [id] routes; serverExternalPackages; instrumentationHook removed; src/instrumentation.ts + instrumentation-node.ts run assertProductionConfig and getDb() at boot and process.exit(1) on refusal (keep the exact `if (NEXT_RUNTIME === "nodejs") { await import(...) }` shape or the Edge bundle breaks). e2e = 46 checks incl. non-zero exit (mutation-tested). `npm audit` 0 vulns via package.json `overrides: {next: {postcss: "$postcss"}}`. Last full matrix green was after D, before E.

## Item E: WRITTEN, NOT PASSING / NOT FULLY RUN
Written (typecheck + build clean): migrations/{sqlite,postgres}/004_website.sql (shows, rjs, podcasts, song_requests); permissions requests:view/requests:moderate (operator+admin), content:manage (admin); config.website (WEBSITE_REQUESTS_TOKEN, WEBSITE_READ_TOKEN, WEBSITE_MAX_PENDING_REQUESTS); startup refuses tokens <32 chars or identical; middleware lets /api/website/* through; src/lib/website.ts (bearer auth, safeEqual, readSmallJson 4KB, cleanText), src/lib/content.ts; storage methods (createSongRequest, countSongRequests, listSongRequests, getSongRequest, moderateSongRequest CAS, content CRUD); routes: api/website/song-requests (POST), api/website/content (GET), api/requests (GET), api/requests/[id] (PATCH), api/admin/content/[kind] and [kind]/[id]; page /requests + RequestsView + sidebar link; ActivityLog badges; SchedulePanel stale footer fixed.
Test: scripts/website-test.ts, `npm run test:website` / `:pg`. Run on SQLite it passed every check up to "backlog cap: first request accepted", which FAILED. Probable cause (NOT confirmed): the CAP server shares the DB with the main server, which already has pending requests, so cap=1 trips at once. Fix the test (separate DB for the CAP server, or assert on the first 503), then run everything after that check: moderation, CAS race, audit lines, admin CRUD, read-endpoint shape, failed-auth throttle, weak/identical token exit. NOT yet run: test:website:pg, test:parity with 004, full matrix after E.
Remaining E: docs/WEBSITE.md (request/response examples, server-to-server only, no CORS), .env.example entries, README section.

## To do next, in order
1. Fix + run test:website and :pg; run test:parity; fix failures.
2. E docs. 3. Full matrix: typecheck, smoke, backend, worker, crossproc, admin (each + :pg), parity, build, e2e, e2e:pg, website, website:pg. Optionally re-run test:routing / test:routing:azuracast (Liquidsoap 2.4.5 installable).
4. F: Dockerfile (same image app+worker, tsx to dependencies), docker-compose.yml (app WORKER_MODE=external, worker, postgres, shared audio volume, 8099 not published), /api/health with worker heartbeat, env docs, backup/restore note. Not buildable here (only `docker compose config`).
5. Final report (changelog, run commands, VERIFIED vs UNVERIFIED with versions, open decisions), update this file, re-zip (exclude node_modules, .next, data, .env).

## Decisions recorded in session 5 (defaults chosen)
Website endpoints are server-to-server only, no CORS. Website schedule feed: future entries with destination WEB_ONLY/BOTH only, title+time+destination, no creator/ids. Request transitions: pending->approved|rejected, approved->played|rejected, rejected->pending, played final; "played" is only a label, nothing is queued or broadcast. Limits: 60/min overall, 30/min per source, 5/10min per optional clientId, pending cap 200. postcss override is a small deviation from Next's pinned copy (build-time only). Still open: scheduled forced entries not re-checked against creator's role at fire time.

## Rules carried over
Modify, do not rewrite. Never claim "broadcast" or "tested on AzuraCast" for anything not run on AzuraCast. Keep SIMULATED default and accurate banners.

---
# HANDOFF: state after session 4 (STOPPED BY OWNER during item C; read this block first)

## Pins (unchanged, final)
AzuraCast 0.23.7 Docker, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, target Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): NOT switched. Repeat this in the final report.

## Environment facts (re-checked this session)
Docker re-check: dockerd starts, `docker pull ghcr.io/azuracast/azuracast:0.23.7` returns 403 from the agent proxy. Every AzuraCast item stays UNVERIFIED. The F image cannot be built here (only `docker compose config`).
Setup that worked: liquidsoap 2.4.5 noble .deb from the GitHub release, `apt install ./x.deb icecast2 ffmpeg curl postgresql`, `npm ci`, `pg_ctlcluster 16 main start`, `su postgres -c "psql -c \"CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'\""`. Use `pkill -f "[n]ext-server"`, never `pkill -f "next start"`.

## Item B: DONE and run (Next 14.2 still, this session)
VERIFIED here (Postgres 16.15 local, Node 22.23): `tsc` clean; test:smoke 20, test:backend 15, test:worker 22 on BOTH SQLite and Postgres (`:pg` scripts); `npm run test:parity` (schema parity, mutation-tested to fail on drift; cannot distinguish INTEGER vs BIGINT width); `test:crossproc` and `:pg` (16 checks: 6 processes, rate limit exactly 10 of 30, no lost lockout updates, concurrent first-start migrate+seed runs once; mutation-tested by removing the advisory lock); `npm run build` with `serverComponentsExternalPackages: ["pg"]`; `test:e2e` and `test:e2e:pg` (real `next start`, two servers on one DB, lockout shared across servers, embedded worker completes item with nobody polling).
Fixes found on the way: scripts made async; `DELETE /api/queue/[id]` was missing `await cancelQueueItem` (errors never reached the client); testdb closes the pool before DROP DATABASE.
Docs updated for B: README (DB, tests, security), docs/WORKER.md limits, .env.example (postgres URL, TRUST_PROXY, DATABASE_POOL_MAX).

## Item C: mostly done
Written and run: `scripts/create-admin.ts` (`npm run create-admin -- --username x [--role] [--display-name] [--reset-password]`, password from hidden prompt or stdin, min 12, not containing username, not a demo password, never as an argument, audited as user_create / user_password_reset, bypasses prod checks via CR_ADMIN_TOOL=1 so it can repair a DB with demo passwords); `test:admin` and `test:admin:pg` (19 checks each, pass). Sessions are now bound to the password hash (`ph` in the token): a reset signs that user out. Schedule POST: priority needs permission trigger_priority AND `confirmed === true`, refusals audited as status "denied"; manual trigger refusals also audited "denied"; SchedulePanel UI shows a confirm dialog and sends `confirmed`; ActivityLog badges: denied/locked red, missed grey. e2e extended to 43 checks (forced matrix, schedule, cancel 403/409/404, audit lines, session invalidation) and PASSED on SQLite and Postgres BEFORE the last edit below.
LAST EDIT, WRITTEN BUT NOT RUN (interrupted): src/lib/adapters/announcement.ts now audits `dispatch` status `sent` (when the engine accepts) and `dispatch` status `completed`; new assertions added to scripts/worker-test.ts (sentLogs >= 22, completed >= 22) and scripts/e2e-start.ts. `tsc` is clean. Run test:smoke, test:backend, test:worker (+:pg), build, test:e2e (+:pg) first; if the worker-test count assertions are wrong (they assume 12+4+6 sends), fix the assertion, not the code.
Remaining in C: README Demo-credentials/SEED section should point to create-admin and say production (`next start`, NODE_ENV=production) does not seed and needs HTTPS (cookie is `secure` in production, browsers drop it over plain http except localhost); note CR_ADMIN_TOOL in docs; note scheduled forced entries are not re-checked against the creator's current role at fire time (created_by is a display name) - open decision.
Known gap for D: unsafe production config only makes requests fail with 500 and logs "Refusing to start in production"; the `next start` process stays UP. Required: make it actually exit non-zero (call assertProductionConfig in src/instrumentation.ts register() for all WORKER_MODEs and verify on Next 15; e2e currently asserts the weaker "process still up" behaviour and must be tightened).

## To do next, in order
1. Re-run everything (above), finish C docs.
2. D Next 15 / React 19: async `params` in every dynamic route (`[id]` routes under src/app/api and any pages), `serverExternalPackages: ["pg"]`, remove `experimental.instrumentationHook`, `npm audit`, startup refusal must stop the process, real `next start` on both DBs, embedded worker still works.
3. E website contract (WEBSITE_REQUESTS_TOKEN / WEBSITE_READ_TOKEN >=32 chars, constant-time compare, disabled when unset; tables shows/rjs/podcasts/song_requests in BOTH migration dirs, parity check must pass; permissions requests:view / requests:moderate for operator+admin; admin-only JSON CRUD; moderation page; docs; tests).
4. F Dockerfile (same image for app and worker, tsx to dependencies), docker-compose.yml (app WORKER_MODE=external, worker, postgres, shared audio volume, 8099 not published), `/api/health` with worker heartbeat, env docs, backup/restore note. Not buildable here.
5. Final report: changelog, exact run commands, VERIFIED vs UNVERIFIED table with versions, open decisions; update this file; re-zip (exclude node_modules, .next, data, .env).

## Open decisions recorded (defaults chosen)
forced replaces everything on air, normal ducks live to 20%; forced = admin + operator only; scheduling (any entry) = admin only; schedule entries >300 s late skipped "missed"; pending >300 s expire; unacknowledged claims <300 s re-sent once; lockout 5 failures, 30 s doubling to 15 min, per-account always, per-IP only with TRUST_PROXY=true (known tradeoff: someone can lock a known username out for up to 15 min); password min 12; CR_ADMIN_TOOL bypass exists (an operator setting it on the server would disable the prod checks).

## Rules carried over
Modify, do not rewrite. Never claim "broadcast" or "tested on AzuraCast" for anything not run on AzuraCast. Keep SIMULATED default and accurate banners.

---
# (Previous handoff, session 3, kept for history; its to-do list is superseded by the block above)

# HANDOFF: state after session 3 (INTERRUPTED MID-ITEM-B; read this block first)

Session 3 was stopped by the owner part-way through item B. **The tree is mid-refactor: it does NOT currently pass typecheck (about 20 errors, all in scripts/) and none of the tests have been run since the refactor.** Last green state was the start of session 3 (v2.2 baseline: typecheck, smoke 20, backend 15, worker 22, routing 18, routing:azuracast 18, build all passed; re-confirmed at session start with Liquidsoap 2.4.5).

## Pins (unchanged, final)
AzuraCast 0.23.7, Liquidsoap 2.4.5, Icecast bundled, Node 22.13+, target Next 15 / React 19. Newer exist (AzuraCast 0.24.1, Liquidsoap 2.4.6/2.4.7): not switched. Repeat this in the final report.

## Docker finding (session 3)
`dockerd` can be started in the sandbox (`nohup dockerd &`, do NOT wrap it in `timeout`), but Docker Hub and ghcr.io return 403 from the agent proxy, so no image can be pulled: AzuraCast 0.23.7 could not be run and every AzuraCast item stays UNVERIFIED. This also means the F Dockerfile cannot be built here, only reviewed and `docker compose config`-checked.

## Done in session 3 (written, NOT yet run)
- `npm i pg`, `@types/pg`. Migrations split: `migrations/sqlite/` (001, 002 moved, new 003) and `migrations/postgres/` (hand-written twins 001, 002, 003). 003 adds `rate_hits` and `login_failures`. A parity check (`scripts/schema-parity.ts`) is planned but NOT written.
- `src/lib/db.ts` rewritten: async `Db` interface, SqliteDb (BEGIN IMMEDIATE, in-process tx mutex) and PgDb (pool, real tx, `?`->`$n`, `insert()` uses RETURNING id), `migrate()` in one tx with `pg_advisory_xact_lock`, `getDb()` now returns a Promise, `closeDb()`.
- `src/lib/adapters/storage.ts`: one `SqlStorage` for both DBs, every DB method now returns a Promise (file ops stay sync). Worker methods (transitionQueueItem, queueFromSchedule in a real tx, closeSchedule, acquireLease ON CONFLICT ... WHERE, releaseLease, leaseInfo) kept with identical SQL. New: countUsers, createUser, updateUserPassword, rateHit (DB-backed, advisory lock on Postgres), pruneRateHits, loginLock, recordLoginFailure (exponential backoff), clearLoginFailures.
- `config.ts`: `dbKind`/`databaseUrl` (file: or postgres://; anything else throws); `seedDemo` defaults to false in production; `seedFlagRaw`. `src/lib/startup.ts`: refuses production start with SEED_DEMO_DATA=true, default/short SESSION_SECRET, or demo accounts still using published passwords (C, partly done). Called from `getDb()`.
- `rateLimit()` now async and DB-backed (cross-process). `clientIp.ts`: only trusts X-Forwarded-For (last hop) when TRUST_PROXY=true. Login route rewritten with per-account lockout (5 failures, 30 s doubling, cap 15 min) plus per-IP counters only when the IP is trusted, audited as failed/locked.
- Callers made async: announcement.ts (advanceQueue's `stillLeader` may return a Promise), worker.ts (prunes rate_hits once a minute), authentication.ts (`await cookies()`), guard.ts (`await headers()`), all API routes (`await storage...`, `await rateLimit`), seed.ts.
- `scripts/testdb.ts`: `CR_TEST_DB=sqlite|postgres` helper (creates and drops a throwaway database; default admin URL `postgres://cr:crtest@127.0.0.1:5432/postgres`). smoke.ts imports it. The final command (awaitifying scripts/backend.ts and worker-test.ts and wrapping `(await storage.x())!.y`) was interrupted and may have applied partially.

## To do next, in this order
1. Finish B: get `npx tsc --noEmit` clean (scripts/*.ts need `await storage...` with parentheses where followed by `!` or `.`, `await cancelQueueItem`, `await rateLimit`, `await getDb()`; worker-test uses `db.run` raw, so make it async). backend.ts and worker-test.ts must also call `setupTestDb(tmp)` instead of hard-coding `file:`. Add npm scripts `test:smoke:pg`, `test:backend:pg`, `test:worker:pg` (`CR_TEST_DB=postgres`). Install: `apt install postgresql`, `pg_ctlcluster 16 main start`, `su postgres -c "psql -c \"CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'\""`. Run everything against BOTH databases. Write schema-parity check. Add a rate-limit cross-process test and lockout test. The smoke test's rate-limit and seeded-user lines need `await`. Add `pg` to Next externals (`experimental.serverComponentsExternalPackages: ["pg"]` on 14, `serverExternalPackages` on 15) and confirm `npm run build` and a real `next start` on both DBs. Update README, docs/WORKER.md limits, .env.example (DATABASE_URL postgres example, TRUST_PROXY).
2. Finish C: `scripts/create-admin.ts` (`npm run create-admin -- --username X [--role] [--reset-password]`, password from prompt or stdin, min 12 chars, audited), confirm forced priority = admin + operator only (permissions.ts already so; schedule POST should also require the priority permission and `confirmed: true`; check SchedulePanel UI sends it), verify every manual/automated trigger is audited (trigger, cancel, schedule_create/cancel, scheduled_trigger, worker audit lines exist). Tests for each.
3. D Next 15 / React 19 (async `params` in every dynamic route, remove `experimental.instrumentationHook`, verify embedded worker with real `next start` and no polling; verify startup refusal actually stops `next start`). `npm audit` reported 1 critical/1 high on Next 14.
4. E website contract (bearer-token song-request endpoint + operator moderation page; authenticated read endpoint for shows/RJs/podcasts/schedule; docs). Planned defaults: `WEBSITE_REQUESTS_TOKEN` and `WEBSITE_READ_TOKEN` (>=32 chars, constant-time compare, endpoint disabled when unset), new tables shows/rjs/podcasts/song_requests in BOTH migration dirs, permissions `requests:view`/`requests:moderate` for operator + admin, admin-only JSON CRUD for content (no UI yet).
5. F Dockerfile (same image for app and worker; move `tsx` to dependencies), docker-compose.yml (app WORKER_MODE=external, worker, postgres, shared audio volume to AzuraCast cr_dir, port 8099 NOT published), `/api/health` with worker heartbeat, env docs, backup/restore note. Cannot be built here (registries blocked).
6. Update the VERIFIED/UNVERIFIED tables with what was actually run, final report, re-zip (exclude node_modules, .next, data, .env).

## Rules carried over
Modify, do not rewrite working parts. Never claim "broadcast" or "tested on AzuraCast" for anything not run on AzuraCast. Keep SIMULATED default and accurate banners. Do not run `pkill -f "next start"`; use `pkill -f "[n]ext-server"`. Defaults already chosen: forced replaces everything on air, normal ducks live to 20%; forced for admin + operator only; schedule entries >300 s late skipped as "missed"; pending >300 s expire; unacknowledged claims <300 s re-sent once.

---
# (Previous handoff, session 2, kept below)

# HANDOFF: state after session 2 (read first)

Session 2 completed item A (background worker). Remaining: B, C, D, E, F and the Docker-only verification below.

## Pins (final, do not change or debate)
AzuraCast 0.23.7 (Docker), Liquidsoap 2.4.5, Icecast as bundled, Node 22.13+, target Next 15 / React 19.
Version check done 2026-12-09: NEWER EXISTS. AzuraCast 0.24.1 stable (Liquidsoap 2.4.6), Liquidsoap v2.4.6/v2.4.7 released, rolling channel uses 2.4.7. Pins kept. Report this in the final report.

## DONE and verified (this sandbox: Ubuntu 24.04, no Docker, Docker Hub unreachable)
- Key problem 1: cr-routing.liq + test.liq fixed for Liquidsoap 2.4.5 (official noble .deb). Breaks were: `source.on_metadata` now needs `synchronous=`; top-level names `out`/`path` shadowed stdlib (renamed). All routing checks pass.
- New: PA mount listener auth test (Icecast htpasswd, hex md5, anonymous gets 401), token must be >=16 chars.
- New harness: `npm run test:routing:azuracast` composes cr-routing.liq with AzuraCast 0.23.7's REAL runtime lib (fetched from the tag, not vendored) in the order ConfigWriter.php emits. Passes. It is NOT a running AzuraCast.
- Read 0.23.7 source: custom section is `pre_broadcast` (key `custom_config`), NOT `bottom` (bottom is written after outputs; old doc was wrong). Sections are dropped entirely if global "Allow Stations to Edit Raw Liquidsoap Configuration" is off. AzuraCast sets harbor bind 0.0.0.0 globally, so the control port must be restricted by network.
- docs/LIQUIDSOAP.md rewritten (install, admin setting, confirm, rollback, port restriction, verified/unverified table).
- typecheck, test:smoke (20), test:backend (15), test:worker (22), test:routing (18), test:routing:azuracast (18) and `npm run build` all pass.

## STILL UNVERIFIED (needs a machine with Docker; say so, never claim)
Install via the AzuraCast UI; env-var pass-through to Liquidsoap (docs recommend literals); icecast-kh mount auth; HLS; a real DJ source through AzuraCast; real PA; the fallback playlist on a real station.

## DONE in session 2: A, background worker (see docs/WORKER.md)
- Worker loop with a DB lease (`worker_lease`), compare-and-set claims, transactional schedule->queue, claim-before-send with `dispatched_at` reconciliation, expiry of stale pending items (300 s) and missed schedule entries (300 s), takeover audit log. `WORKER_MODE=embedded|external|off`; embedded starts from `src/instrumentation.ts` (+ `src/instrumentation-node.ts`, split needed for Next's edge bundle); `npm run worker` is the standalone process (SIGTERM releases the lease).
- Page polls (`/api/queue`, `/api/station`) no longer advance anything. Station API returns `worker` status; header shows a red badge when no worker heartbeat.
- Migration `002_worker.sql` (queue.dispatched_at, worker_lease). It is portable SQL: B must apply it to Postgres, and B must implement the new StorageAdapter methods (`transitionQueueItem`, `queueFromSchedule`, `closeSchedule`, `acquireLease`, `releaseLease`, `leaseInfo`) with the same atomic semantics (Postgres: `INSERT ... ON CONFLICT DO UPDATE ... WHERE`, `UPDATE ... WHERE status = $from`, real transaction).
- SQLite now sets `busy_timeout = 5000` for multi-process use.
- New tests: `npm run test:worker` (22 checks; 3 real worker processes + fake engine: exactly-once dispatch and scheduling, kill -9 takeover, orphan claim recovery, expiry, engine restart, SIGTERM handover). Also verified by hand: real `next start` completes a queued item with nobody polling; `WORKER_MODE=off` leaves it pending and `/api/station` reports `running:false`.
- Test change: scripts/backend.ts now models an engine-acknowledged playing item (sets `dispatched_at`), because an unacknowledged 'playing' row is now (correctly) re-sent.
- `experimental.instrumentationHook` in next.config.mjs is a Next 14 requirement: remove it in D.
- NOT verified: worker against a running AzuraCast; multi-host (needs B); worker as a Docker service (F).

## NOT STARTED (do in this order; run typecheck, test:smoke, test:backend, test:worker, build after each)
B Postgres StorageAdapter + migrations selected by DATABASE_URL; cross-process rate limiting (or document)
C security: refuse prod start with SEED_DEMO_DATA=true or default SESSION_SECRET; first-admin script; login lockout/backoff; forced priority limited to small role + server-confirmed; audit every manual and automated trigger
D Next 15 / React 19 (async cookies()/headers()/params)
E website contract: bearer-token song-request endpoint (status "pending", operator moderation view) + authenticated read endpoint for schedule/shows/RJs/podcasts; docs
F Dockerfile + docker-compose (app, worker, Postgres), health endpoint, env docs, backup/restore, shared volume so cr_dir is readable from the AzuraCast container; no secrets in repo
Also: if Docker is available, run AzuraCast 0.23.7 and verify the install steps in docs/LIQUIDSOAP.md, then update the table.

## Decisions made / open for the owner
- Used `pre_broadcast`, literals instead of env vars, PA mount `/pa` with htpasswd + network restriction.
- Worker defaults chosen (owner may change): schedule entries >300 s late are skipped as 'missed'; pending items >300 s old expire; unacknowledged claims are re-sent once if younger than 300 s.
- Still to decide: what "priority" does to music (current: forced replaces everything, normal ducks live to 20%); who may send forced (propose: admin + operator only; rj never).
