# College Radio Control Room

Operator console for an AzuraCast-based college internet radio station. Next.js 16 (App Router) / React 19, TypeScript, Tailwind, Lucide, SQLite or PostgreSQL.

> **Status: prototype.** Announcements are **simulated** by default. A Liquidsoap backend exists (`docs/LIQUIDSOAP.md`), verified on Liquidsoap 2.4.5 (standalone and with AzuraCast 0.23.7's runtime library); NOT run on an actual AzuraCast install or a real PA.

## Documents for people (session 19; all NOT VERIFIED on real systems)
[docs/OPERATOR_GUIDE.md](docs/OPERATOR_GUIDE.md) (destinations, normal vs forced, random announcements, "Programme schedule"), [docs/RJ_GUIDE.md](docs/RJ_GUIDE.md) (BUTT / Mixxx), [docs/VENUE_PA.md](docs/VENUE_PA.md), [docs/LICENSING_CHECKLIST.md](docs/LICENSING_CHECKLIST.md) (questions only), [docs/HANDOVER.md](docs/HANDOVER.md).

## Install and run
Requires **Node.js 22.13+** (uses the built-in `node:sqlite`, so no native database packages).

```bash
npm install
cp .env.example .env      # optional; works with no changes in demo mode
npm run dev               # http://localhost:3000
```
Production: `npm run build && npm start` (set a real `SESSION_SECRET` first; unsafe configuration makes the process exit with code 1, see "Production accounts and HTTPS").

## Docker Compose
`cp .env.docker.example .env`, set the two secrets, `docker compose up -d --build`, then create the first administrator. Full steps, health check, AzuraCast wiring, backup and restore: [docs/DEPLOY.md](docs/DEPLOY.md). The image has **not** been built or run yet: the checklist for the first real run (Docker, AzuraCast 0.23.7, measurements, control-port exposure) is [docs/FIRST_DEPLOY_RUNBOOK.md](docs/FIRST_DEPLOY_RUNBOOK.md).

## Demo credentials (development only)
Created on first run **only when `NODE_ENV` is not `production`** (or `SEED_DEMO_DATA=true`, which production refuses). These are published passwords: never use them on a reachable server.
| Role | Username | Password | Can do |
|---|---|---|---|
| Administrator | `admin` | `admin123` | Everything |
| Operator | `operator` | `operator123` | Trigger normal announcements, cancel pending, pause random announcements, TTS preview, logs. Forced (priority) only if an administrator grants it |
| RJ | `rj` | `rj12345` | Read-only: dashboard, monitoring, library, schedule |

Reset the dev database with `npm run db:reset`.

## Production accounts and HTTPS
`next start` (`NODE_ENV=production`) does **not** seed anything. Create the first administrator from the server shell:
```bash
npm run create-admin -- --username alice --role admin --display-name "Alice"
# password: hidden prompt, or piped on stdin; never an argument. Min 12 chars, must not contain the username or be a demo password.
npm run create-admin -- --username alice --reset-password    # also signs that user out everywhere
```
`create-admin` and `npm run worker` read `.env` files with Next's own loader, so they see the same settings as the app (`.env.production` is read only when `NODE_ENV=production`). `create-admin` never creates demo accounts, so on a fresh development database only your account exists. Both actions are written to the audit log (`user_create`, `user_password_reset`). The tool sets `CR_ADMIN_TOOL=1` for itself so it can repair a database that still holds demo passwords; the app's production checks are skipped only in that tool process. **Never set `CR_ADMIN_TOOL` on the server process**: it would disable those checks.

The session cookie is `secure` in production, so browsers drop it over plain `http://` (except `localhost`). Serve the app over HTTPS (reverse proxy) or sign-in will appear to succeed and then bounce back to the login page. Behind a proxy set `TRUST_PROXY=true`.

Role notes: priority ("forced") announcements need the `announcement:force` permission: an eligible role (administrator or operator; an RJ can never hold it) **and** a per-user grant (`users.can_force`). Administrators hold it by default, operators do not until an administrator grants it on the **Users** page (`PATCH /api/users/:id`, audited as `permission_change`; takes effect on the next request). A forced trigger also needs the server-checked `confirmed` flag, and every refusal is audited with the user named. Scheduling is administrator-only; a scheduled forced entry is re-checked against its creator's CURRENT grant when it comes due and is skipped (status `denied`, audited once) if the grant was revoked. Random announcements (off by default): operators and admins can pause them, only administrators change the rules; see `docs/RANDOM_ANNOUNCEMENTS.md`.

## Local demonstration walkthrough
1. Sign in as `admin`. The header shows **DEMO / OFFLINE MODE** and **ANNOUNCEMENTS SIMULATED** because AzuraCast is not configured.
2. **Audio library**: preview sample audio, activate the draft, or upload your own mp3/wav/ogg (stored as draft until activated).
3. **Announcements**: choose an announcement, destination (PA ONLY / WEB RADIO ONLY / BOTH) and priority. Priority asks for confirmation. Watch the queue move pending, playing, completed (simulated).
4. **Text-to-speech**: demo engine makes a tone melody (not speech). Approve it to add it to the library.
5. **Schedule**, **Monitoring** and **Activity log** (filter by date, operator, action, status).
6. Sign in as `rj` to confirm read-only behaviour; trigger buttons are disabled and the API returns 403.

## Connect AzuraCast
Set in `.env` (server-side only, never `NEXT_PUBLIC_`):
```
AZURACAST_BASE_URL=https://radio.example.edu
AZURACAST_STATION_ID=1            # numeric id or shortcode
AZURACAST_API_KEY=                # optional for public now-playing data
```
The server calls only the documented `GET {base}/api/nowplaying/{station}` endpoint and checks the listen URL is reachable. If the call fails, the app falls back to demo data and says why.

**When AzuraCast is not connected (part 15):** if the two values are empty, or AzuraCast does not answer, every signed-in page is dimmed and a message says so: "AzuraCast is not connected. Set AZURACAST_BASE_URL and AZURACAST_STATION_ID in cr/.env.local and restart." (not configured) or "AzuraCast is not reachable at <origin>. Check that it is running." plus a short reason (configured but down). It uses the existing 5-second station poll and goes away by itself, without a reload, when the poll succeeds. Once the station has been connected in that browser tab, two failed polls in a row are needed before it comes back. While it is shown the dashboard cards say "not connected" and no demo track, listener count or playlist is displayed. The only control in it is **Sign out**. The Emergency page is covered like every other signed-in page (an open question for the owner, see HANDOFF). The API key is never shown.

Footer: every signed-in page ends with a one-line footer (station, Control Room + version, year, "Staff only"). Optional `PUBLIC_WEBSITE_URL=https://...` (server-side) adds a "Public website" link; blank = no link, nothing is invented. Not available from that endpoint, so shown as "not reported": uptime, fallback status.

## Website: song requests and published content
The public website's **server** (never browser code; no CORS) can `POST /api/website/song-requests` and `GET /api/website/content`, each with its own bearer token (`openssl rand -hex 32`):
```
WEBSITE_REQUESTS_TOKEN=     # blank = endpoint disabled
WEBSITE_READ_TOKEN=         # blank = endpoint disabled; must differ from the other
REQUEST_CONTACT_RETENTION_DAYS=30   # 0 = never erase
```
The website project calls these two values `CONTROL_ROOM_API_KEY` (= `WEBSITE_REQUESTS_TOKEN`) and `CONTROL_ROOM_READ_KEY` (= `WEBSITE_READ_TOKEN`).
Staff moderate requests on **/requests**. Approving or marking one "played" only records a decision: nothing is queued or broadcast. Shows, RJs and podcasts are edited by administrators on **/content** (or through the JSON API). Song-request contact details and requester names are erased automatically after `REQUEST_CONTACT_RETENTION_DAYS` (default 30; 0 = keep) and can be erased at once with the "Erase contact" button. Examples, limits and status codes: [docs/WEBSITE.md](docs/WEBSITE.md).

## Architecture
```
src/lib/adapters/
  azuracast.ts       AzuraCastAdapter     read-only station info
  announcement.ts    AnnouncementAdapter  queue, scheduling, pluggable backend (simulated | liquidsoap)
  storage.ts         StorageAdapter       one SQL implementation for SQLite (node:sqlite) and PostgreSQL (pg); drivers in src/lib/db.ts
  tts.ts             TTSAdapter           piper | demo | none
  authentication.ts  AuthenticationAdapter  scrypt passwords + signed httpOnly cookie
  upload.ts          audio validation by extension AND file signature
src/lib/worker.ts       background worker (lease + loop), see docs/WORKER.md
migrations/sqlite|postgres/*.sql   schema twins (applied automatically at startup, checked by `npm run test:parity`)
src/app/api/*             protected routes, each calls guard(permission)
```
`DATABASE_URL` is a `file:` path (SQLite) or a `postgres://` URL (PostgreSQL); anything else is a startup error. Both are tested (see Tests). Supabase is not wired in (it is plain Postgres, so a Supabase connection string should work, but that was NOT tested).

## Security
Server-side role checks on every API route; same-origin check on mutating requests; httpOnly SameSite cookies; input validation; upload size/type/signature checks (`MAX_UPLOAD_MB`); rate limits on trigger, TTS and login stored in the database (shared by all processes); per-account login lockout with exponential backoff (5 failures, then 30 s doubling to 15 min); X-Forwarded-For is ignored unless `TRUST_PROXY=true`; full audit log in the database; priority triggers require a server-checked `confirmed` flag. Change `SESSION_SECRET` in production.

## Text-to-speech (Piper)
Install Piper from the current `piper-tts` package on PyPI (`python3 -m venv v && v/bin/pip install piper-tts`; the old rhasspy/piper repository is archived), download `.onnx` voices (with their `.onnx.json`) into a folder, then:
```
TTS_ENGINE=piper
PIPER_BIN=/usr/local/bin/piper
PIPER_MODEL_DIR=/path/to/voices
```
If Piper is selected but not set up, the TTS page shows a setup message. `TTS_ENGINE=none` disables it.

**Default Hindi voice: `hi_IN-pratham-medium`** (owner, session 28; no pronunciation problems reported so far). The TTS page preselects the first voice alphabetically, which is pratham among the two tested voices; a voice added later that sorts before it would become the preselected one.

**Run end to end in session 27** (Piper 1.9.0 from `pip install piper-tts` in a venv, two Hindi voices `hi_IN-pratham-medium` and `hi_IN-priyamvada-medium`, each a 63.5 MB `.onnx` with its `.onnx.json` in the same folder; the wheel carried what Piper needs, no apt espeak package was installed). The adapter's arguments (`--model`, `--output_file`, text on stdin) work. Each voice returned a 22050 Hz mono 16-bit WAV in about 1 s for a two-sentence Hindi text; a voice folder without the `.json` gives HTTP 500 "Piper failed", an empty folder 503. Through the app on SQLite and PostgreSQL: preview, operator refused on approve (403), administrator approves (an ACTIVE library clip, source `tts`), operator announces it, the worker completes it with the SIMULATED backend. `PIPER_BIN=/path/to/venv/bin/piper PIPER_MODEL_DIR=/path/to/voices npm run test:piper` (and `:pg`; 33 checks each, exit 2 = skipped when those are not set) repeats all of it.
**Not judged:** whether the speech is intelligible and correct Hindi. No speech recogniser could be installed (the sandbox cannot fetch model files), so the test only checks that the audio is speech-like (share of frames with sound and loudness variation, calibrated against the demo tone) and the WAV format. A person must listen to the sample clips and choose the default voice. The first voice in the folder (alphabetical) is the default shown in the TTS page. Piper is not in the Docker image. English text read by a Hindi voice works but its pronunciation was not judged. A fresh synthesis took about 1 s on this machine; the speed on the real server is unknown.

## Known limits
- In simulated mode, priority is queue ordering only and destinations are labels.
- The queue and scheduler are advanced by a background worker (`docs/WORKER.md`), embedded in the server by default or run with `npm run worker`. Pages no longer drive them.
- `npm run test:smoke` exercises the server logic. `npm run test:worker` runs real worker processes against a fake engine (exactly-once, kill -9 takeover, reconciliation). `npm run test:backend` tests the Liquidsoap adapter against a fake control service. `npm run test:routing` needs real Liquidsoap + Icecast (see `docs/LIQUIDSOAP.md`).
- `ANNOUNCEMENT_BACKEND=liquidsoap` without both URL and token falls back to simulated and the banner says so.

## Operations scripts (session 21-24; tested only against local Icecast, SQLite and PostgreSQL, NOT on AzuraCast or a venue)
`npm run stream-monitor -- <url>` (is the stream up and audible; for cron), `npm run venue-watchdog -- <url> --player "<cmd {url}>"` (keeps the venue PA player connected, alerts by webhook), `npm run backup` / `npm run restore -- <dir> --yes` (database + audio, checksummed), `npm run db-backup-check -- --backup-dir <dir>` (database reachable, newest backup recent, checksums match, core tables not empty; for cron). Usage, exit codes, limits and what is NOT VERIFIED: [docs/DEPLOY.md](docs/DEPLOY.md) (sections "Backup and restore scripts" and "Operations scripts").

## Tests (all need Node 22.13+; Postgres ones need a local Postgres, see HANDOFF.md)
```
npm run typecheck
npm run test:smoke      # likewise: test:backend, test:worker, test:crossproc (one `npm run` each, SQLite)
npm run test:smoke:pg   # likewise :pg for the others: PostgreSQL (CR_TEST_DB=postgres; each run makes and drops its own database)
npm run test:parity                                                   # SQLite and PostgreSQL migrations describe the same schema
npm run test:admin && npm run test:admin:pg                           # create-admin as a real process
npm run build && npm run test:e2e && npm run test:e2e:pg              # real `next start` processes
npm run test:website && npm run test:website:pg                       # website contract (after build)
npm run test:health && npm run test:health:pg                         # /api/health and standalone worker (after build)
npm run test:security && npm run test:security:pg                     # hostile requests against local servers (after build)
npm run test:control-port                                             # hostile requests to a real local Liquidsoap control port
PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:csp   # nonce CSP in a real browser (after build); test:csp:pg needs an EMPTY PostgreSQL database in CR_DATABASE_URL
npm run test:ops-monitor && npm run test:ops-watchdog                 # stream monitor and venue watchdog against a local Icecast (needs apt icecast2 + ffmpeg)
npm run test:piper && npm run test:piper:pg                           # real Piper through the adapter and the app (needs PIPER_BIN and PIPER_MODEL_DIR with .onnx + .onnx.json; else exit 2 = skipped)
npm run test:dbcheck && npm run test:dbcheck:pg                       # db-backup-check against real backups, damaged on purpose (the :pg one needs PostgreSQL + pg_dump)
npm run test:backup && npm run test:backup:pg                         # backup/restore, real backup then restore, data compared (the :pg one needs PostgreSQL + pg_dump)
npm run test:proxy                                                    # nginx (apt, 1.24) in front of the real built cr and website: TRACE/TRACK = 405, Host, X-Forwarded-For (after build here AND in ../college-radio)
```

## NOT VERIFIED
This README describes tools and tests that were run only on local SQLite, PostgreSQL 16, a local Icecast and ffmpeg. Nothing here was run on AzuraCast, a real PA, a venue, a real CDN, Supabase or Docker. Piper speech was produced and run through the app in session 27, but nobody has listened to it yet (intelligibility and voice choice are open); Piper was not run in Docker or on the real server. The new `db-backup-check` is tested only as described in docs/DEPLOY.md.

## NOT VERIFIED (session 29)
Docker, AzuraCast, Liquidsoap routing, Piper, Supabase, a CDN, a real PA or venue, and image optimisation against a real public AzuraCast host. The 15 December 2026 Next.js security patch was not yet published.

## NOT VERIFIED (part 15, tasks 1 to 3)
The "AzuraCast not connected" layer, the footer and the removed SIMULATED text were tested with a local stub AzuraCast in Chromium only. Not run against a real AzuraCast, on a phone, or on the owner's Windows machine by me.

## Desk microphone (Go live > Speak from this computer)

| Setting (`cr/.env.local`, then restart) | Default | Meaning |
|---|---|---|
| `LIVE_SOURCE_HOST` | host of `AZURACAST_BASE_URL` | AzuraCast streamer host |
| `LIVE_SOURCE_PORT` | none (required) | streamer port, 1 to 65535 |
| `LIVE_SOURCE_MOUNT` | `/` | mount point, starts with `/` |
| `LIVE_SOURCE_USER` | none (required) | streamer account name |
| `LIVE_SOURCE_PASSWORD` | none (required, secret) | streamer account password; server only |
| `LIVE_SOURCE_TLS` | off | `1`, `true` or `yes` connects with TLS |
| `LIVE_MIC_IDLE_SEC` | 10 (3 to 120) | switch off after this long without audio |
| `LIVE_MIC_MAX_MINUTES` | 240 (1 to 1440) | longest session |

The button needs `ffmpeg` on the Control Room machine, https (or localhost) in the browser, and exactly one Control Room process (the session is held in memory). Docker: the image installs ffmpeg and `docker-compose.yml` passes these settings through from `.env` (put them there, then `docker compose up -d --build`). `LIVE_SOURCE_HOST` must be reachable from inside the container (not `127.0.0.1`). Phones need the Control Room on https. The image has not been built or run by the author.

Access: administrators always; an RJ only after an operator or administrator ticks them under Go live > Who may use the microphone; operators cannot use it.

NOT VERIFIED
