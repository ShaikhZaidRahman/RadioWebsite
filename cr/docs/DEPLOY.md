# Deploying with Docker Compose

Services: `app` (web, `WORKER_MODE=external`), `worker` (same image), `postgres` (16). Announcements stay **SIMULATED** until you configure Liquidsoap.

> **First-deployment checklist with expected outputs and pass/fail criteria for every step below: docs/FIRST_DEPLOY_RUNBOOK.md.**
>
> **Not yet built or run.** The development environment cannot pull images. Checked: `docker compose config`, and a rehearsal of the image's file set with production-only dependencies (`next start` + worker, `test:health:pg`). Do the "First deployment checks" below on your machine.

## Setup
```bash
cp .env.docker.example .env      # set POSTGRES_PASSWORD and SESSION_SECRET: openssl rand -hex 32 (each)
chmod 600 .env
docker compose up -d --build
docker compose run --rm app node_modules/.bin/tsx scripts/create-admin.ts --username alice --role admin
```
The password is asked at a hidden prompt. Nothing is seeded: until you create it there is no account.

### HTTPS (required for sign-in)
The session cookie is `secure`, so browsers drop it over plain `http://` (except `localhost`). The app is published on `127.0.0.1:3000`; put a TLS reverse proxy in front that **preserves the Host header** (writes are refused when `Origin` and `Host` differ), then set `TRUST_PROXY=true`. Caddy example: `control.example.edu { reverse_proxy 127.0.0.1:3000 }`.

## Settings
Set in `.env`; only variables listed in `docker-compose.yml` reach the containers. After a change run `docker compose up -d`.

| Variable | Default | Notes |
|---|---|---|
| `POSTGRES_PASSWORD` | required | Use hex. It only takes effect when the database volume is first created |
| `SESSION_SECRET` | required | 32+ characters. Changing it signs everyone out |
| `APP_BIND`, `APP_PORT` | 127.0.0.1, 3000 | Published address |
| `TRUST_PROXY` | false | |
| `ANNOUNCEMENT_BACKEND` | simulated | `liquidsoap` also needs the two variables below |
| `LIQUIDSOAP_CONTROL_URL`, `LIQUIDSOAP_CONTROL_TOKEN` | empty | docs/LIQUIDSOAP.md |
| `AZURACAST_BASE_URL`, `AZURACAST_STATION_ID`, `AZURACAST_API_KEY` | empty | Station information only |
| `WEBSITE_REQUESTS_TOKEN`, `WEBSITE_READ_TOKEN`, `WEBSITE_MAX_PENDING_REQUESTS` | empty, empty, 200 | docs/WEBSITE.md. The website project calls these `CONTROL_ROOM_API_KEY` and `CONTROL_ROOM_READ_KEY` |
| `REQUEST_CONTACT_RETENTION_DAYS` | 30 | Song-request contact and requester name are erased after this many days (0 = keep). docs/WEBSITE.md |
| `PROXY_BIND`, `PROXY_PORT` | 127.0.0.1, 8080 | Only for the optional `proxy` service (below) |
| `WORKER_TICK_MS`, `WORKER_LEASE_MS`, `WORKER_SCHEDULE_MAX_LATE_SEC`, `WORKER_PENDING_MAX_AGE_SEC` | 1000, 30000, 300, 300 | docs/WORKER.md |
| `MAX_UPLOAD_MB`, `DATABASE_POOL_MAX`, `TTS_ENGINE` | 10, 10, demo | Piper is not in the image |

## Health
`GET /api/health` (no sign-in): `{"status":"ok|degraded","database":"ok","worker":{"mode","running","lastBeatAt"}}`.
200 while the database answers, 503 if it does not. `?require=worker` is also 503 without a fresh worker heartbeat; point monitoring at that.
Docker marks containers unhealthy but does not restart them for it; `restart: unless-stopped` only restarts a process that exits.

## Connecting to AzuraCast (UNVERIFIED)
First follow docs/LIQUIDSOAP.md. Then both of these:
1. **Audio files.** Start this project first (so the `cr_audio` volume is created with the right ownership). In AzuraCast's `docker-compose.override.yml`:
   ```yaml
   services:
     web:
       volumes:
         - cr_audio:/var/azuracast/cr_audio:ro
   volumes:
     cr_audio:
       external: true
   ```
   and use `cr_dir = "/var/azuracast/cr_audio"` in the Liquidsoap custom section. Check Liquidsoap can read the files.
2. **Control port.** Do **not** publish 8099. Preferred (session 10, UNVERIFIED): a private network shared only by AzuraCast `web`, `app` and `worker`: `docker network create --internal cr_control`, then `docker compose -f docker-compose.yml -f docker-compose.azuracast.yml up -d` (the overlay file and the AzuraCast-side override are explained in its header; control URL `http://azuracast-control:8099`), and check with `scripts/verify-control-port.sh`. Alternative: put `app` and `worker` on AzuraCast's Docker network (find its name with `docker network ls`) in a `docker-compose.override.yml` here:
   ```yaml
   services:
     app:
       networks: [default, azuracast]
     worker:
       networks: [default, azuracast]
   networks:
     azuracast:
       external: true
       name: <azuracast network name>
   ```
   Then `LIQUIDSOAP_CONTROL_URL=http://web:8099`, `ANNOUNCEMENT_BACKEND=liquidsoap`.

## Backup and restore
Back up the database **and** the audio; keep `.env` separately and securely. Test a restore before relying on it.
```bash
# backup
docker compose exec -T postgres pg_dump -U cr -d cr -Fc > cr-$(date +%F).dump
docker compose run --rm --no-deps -T app tar -C /app/data -czf - . > cr-files-$(date +%F).tgz

# restore (stop writers first)
docker compose stop app worker
docker compose up -d postgres
docker compose exec -T postgres pg_restore -U cr -d cr --clean --if-exists --single-transaction < cr-YYYY-MM-DD.dump
docker compose run --rm --no-deps -T app tar -C /app/data -xzf - < cr-files-YYYY-MM-DD.tgz
docker compose up -d
```
A restored queue is handled by the worker rules: old pending items expire instead of broadcasting late (docs/WORKER.md).
`docker compose down -v` **deletes** the database and audio volumes.

### Backup and restore scripts (session 23, `scripts/ops/backup.mjs` and `restore.mjs`)
One command makes a self-checking backup of the database **and** the audio; another restores it and proves the result. They read `DATABASE_URL` and `DATA_DIR` (and `.env`) like the app, or take `--database-url` / `--data-dir`.
```bash
npm run backup -- --out /var/backups/cr            # writes /var/backups/cr/cr-backup-<UTC time>/ (directory 700, files 600)
npm run restore -- /var/backups/cr/cr-backup-20261209T101500Z                  # verifies only, changes nothing, exit 2
# stop the app and the worker, then:
npm run restore -- /var/backups/cr/cr-backup-20261209T101500Z --yes            # empty target
npm run restore -- /var/backups/cr/cr-backup-20261209T101500Z --yes --force    # target already has data: it is MOVED aside, never deleted
```
- **Contents:** `database.sqlite` (SQLite, online-safe `VACUUM INTO`) or `database.dump` (PostgreSQL `pg_dump -Fc` in one exported snapshot), `audio.tgz`, `images.tgz` (pictures of RJs, shows and podcasts; always written, empty if there are none; backups made before this existed still restore and leave the images folder untouched), `manifest.json` (per-table row counts and content hashes, every audio file's sha256, applied migrations; no passwords, no URLs) and `SHA256SUMS`.
- **Restore checks, in this order, each before the next step touches live data:** checksums (any changed, missing or extra file stops it), manifest, audio archive safety (absolute paths, `..`, anything outside `audio/`, links and special files are refused), audio extracted to a staging directory and compared with the manifest, then the database. SQLite: the copy is integrity-checked and fingerprinted against the manifest and only then moved into place; an existing database is refused without `--force`, with it the old file and its `-wal`/`-shm` are renamed to `.pre-restore-<time>`. PostgreSQL: the target database must already exist; a target with tables is refused without `--force`; `pg_restore --clean --if-exists --single-transaction --no-owner --exit-on-error`, then every table is fingerprinted. Last, the old `audio/` is renamed to `audio.pre-restore-<time>` and the staged audio takes its place.
- **Exit codes:** 0 done and verified; 1 failed (checksum, manifest, archive, tool or data mismatch); 2 usage error or refused (no `--yes`, target exists without `--force`, backup and target are different database kinds). `backup --strict` also exits 1 if a database row points at an audio file that is not in the backup (the backup is still written; without `--strict` it is a warning and is recorded in the manifest).
- **Order inside a backup:** database first, then audio. A file uploaded in between is then only an unreferenced file in the archive; the other order could leave a row without its file. A file *deleted* in between can still do that, which is why every announcement row is checked against the archive.
- **Needs:** Node 22.13+, `tar`; for PostgreSQL also `pg_dump` / `pg_restore` on PATH, of the same or a newer major version than the server. Passwords reach them through environment variables, never the command line.
- **Docker compose:** the app image (`node:22-bookworm-slim`) has **no** `pg_dump`, so these scripts cannot make a PostgreSQL backup from inside it; for the compose stack keep using the procedure above. Run the scripts on a host that has the PostgreSQL client tools and can reach the database, or on a SQLite install. Not tried in a container.
- **Limits:** SHA256SUMS detects damage and casual edits, not an attacker who rewrites the backup directory (the manifest cross-check still catches a forged table or audio hash, but not a forged dump that matches a forged manifest); keep backups off the server and, if they matter, sign or encrypt them yourself. Restoring a *different* database kind (SQLite to PostgreSQL or back) is refused. A PostgreSQL restore that commits and then fails the final comparison cannot be rolled back (the script says so, exits 1 and leaves the audio alone). Backups are not encrypted. The scripts cannot detect a running app or worker: stop them first.
- **What was run (session 23):** `npm run test:backup` (SQLite) and `npm run test:backup:pg` (PostgreSQL 16.16 from Ubuntu apt, pg_dump/pg_restore 16): **50 checks each, all PASS**. The source database is made by the real app code (migrations + demo seed + real audio) plus awkward rows (unicode, quotes, newlines, NULLs, a 300 kB upload, an id counter deleted before the backup); every backup and restore runs through the real CLI. Covered: backup contents and permissions; manifest equals source; restore into an empty target with every table's rows and content hash and every audio file compared byte for byte; the app opening the restored data; id counters continuing; refusal to overwrite and `--force` with the old data kept aside; wrong database kind; 9 kinds of damaged backup (flipped byte in audio or database, edited/missing manifest, missing SHA256SUMS or audio, truncated database, extra or path-traversal entry in SHA256SUMS); a manifest forged together with SHA256SUMS; 4 hostile audio archives with valid checksums (symlink, `..`, absolute path, outside `audio/`); missing audio detected and `--strict`; unreachable database leaves no half-written directory and does not echo the password; no audio directory at all; a backup taken while another connection inserts ~90 rows is restorable and consistent. Mutation check: removing the archive check, the checksum comparison or the SQLite fingerprint comparison made 4, 9 and 1 of the SQLite checks fail.
- **NOT VERIFIED:** inside Docker or against the compose PostgreSQL; PostgreSQL other than 16 and a `pg_dump` older than the server; a database of realistic size (the largest run was well under 1 MB of rows and 0.3 MB of audio; time and disk use for gigabytes are unknown); backup storage off the server (nothing is uploaded by these scripts); Windows or macOS (tar and path handling untested); a restore while the app is running (unsupported); restoring a backup made by a different version of these scripts (`format: 1` is the only one).

## Operations scripts: stream monitor, venue watchdog, backup (session 21-24)
Three small command-line tools in `scripts/ops/`. They need only Node 22+ (the monitor also needs `ffmpeg` on PATH, backup needs `tar` and for PostgreSQL `pg_dump`/`pg_restore`). They store nothing and install nothing, and none of them touches the Control Room database except backup/restore. Usage of the backup tool is in the section above.

### Stream monitor: `npm run stream-monitor -- <stream-url>` (one-shot, for cron or a systemd timer)
Is the stream reachable, and is there sound? It checks HTTP (status 200, an audio content type, first bytes), then listens as one listener for `--seconds` (default 15) and runs ffmpeg `silencedetect`.
```bash
npm run stream-monitor -- https://radio.example.edu/listen/college_radio/radio.mp3 --seconds 15 --silence-db -50 --silence-sec 5 --json
CR_MONITOR_WEBHOOK=https://hooks.example.edu/xyz npm run stream-monitor -- <url>     # keeps the webhook URL out of `ps`
```
- **Exit codes:** 0 OK; 1 SILENT (silence of at least `--silence-sec` inside the sample; the output names where it started); 2 usage error or ffmpeg missing; 3 UNAVAILABLE (HTTP error, connection refused, no data, stream ended or dropped mid-sample, stall).
- **Webhook** (`--webhook <url>` or `CR_MONITOR_WEBHOOK`): one JSON POST `{status, exit_code, text, url, detail, silence, checked_at, host}` on every non-OK result, also on OK with `--webhook-on-ok`; one retry; a failed webhook is printed to stderr and does **not** change the exit code. A webhook URL containing `user:password@` is not supported (nothing is delivered); the failure message does not print the password. Credentials in the stream URL are sent as an Authorization header and masked in output.
- **Scheduling it** is yours: for example a cron line every 5 minutes (`*/5 * * * * cd /opt/cr && npm run -s stream-monitor -- <url> --webhook-on-ok >> /var/log/cr-monitor.log 2>&1`) or a systemd timer. It sends an alert on every failing run, not once per outage, so choose the interval with that in mind. The cron/systemd lines are examples and were **not** run.
- **A short dropout** below `--silence-sec` is deliberately not reported (a 1 s gap under a 3 s threshold gave exit 0 in the test).

### Venue watchdog: `npm run venue-watchdog -- <stream-url> --player "<command with {url}>"` (long-running, for a service manager)
Keeps the player that feeds the venue PA connected. It probes the URL, starts the player, and when the player exits logs `DROP`, waits 1, 2, 4 ... up to `--max-backoff` seconds (default 30), probes again and restarts. It does **not** judge the audio (that is the monitor).
```bash
npm run venue-watchdog -- https://radio.example.edu/listen/college_radio/radio.mp3 \
  --player "ffplay -nodisp -autoexit -loglevel error -rw_timeout 10000000 {url}" --alert-after 30 --stable 20
CR_WATCHDOG_WEBHOOK=https://hooks.example.edu/xyz npm run venue-watchdog -- <url> --player "..."
```
- `--player` is split on whitespace and run **without a shell** (no quoting, no pipes); every `{url}` is replaced by the stream URL.
- **Alerts:** one `DOWN` webhook once downtime reaches `--alert-after` seconds (default 30), one `RECOVERED` after the player has stayed up `--stable` seconds (default 20, or half of `--alert-after` if smaller; must be shorter than `--alert-after`, otherwise usage error). Downtime runs from the drop until the player has been stable, so a player that keeps restarting and dying still alerts. A drop that is back and stable sooner sends nothing (logged as a short drop). Payload `{status, text, url (masked), detail, down_since, downtime_seconds, checked_at, host}`; a failed webhook (one retry) goes to stderr and never stops the watchdog.
- **Signals / exit codes:** SIGTERM or SIGINT stops the player (SIGTERM, SIGKILL after 3 s) and exits 0; 1 = internal error; 2 = usage error (bad option, player command not found, no `{url}`).
- **Known limits:** hang detection exists since session 31 (`--hang-after`, below) but needs Linux and only sees the player's own process; a player that is busy but produces nothing is not caught. Credentials in the URL are masked in the watchdog's logs and alerts, but the player receives the real URL, so they are visible in `ps` on that machine. If the watchdog itself is SIGKILLed the player keeps running.

#### Watchdog options added in session 31: hang detection, silence detection and the local backup player
| Option | Default | What it does |
|---|---|---|
| `--hang-after S` | 30 (0 = off; allowed 3 to 3600) | A player that is running but shows no activity for S seconds is HUNG: it is killed (SIGKILL to its process group) and handled like an exit. Activity is read from `/proc/<pid>` (thread context switches and CPU time), so this is **Linux only**. A frozen (SIGSTOP) or deadlocked player is caught; one stuck in a busy loop, or with its own timers that keep waking it, looks alive and is NOT. |
| `--silence-after S` | 20 (0 = off; allowed 2 to 600) | Samples the stream with ffmpeg `silencedetect` (-50 dB, needs ffmpeg) and treats S seconds of silence as DOWN even though the player is running. Checked while the main player or the backup runs. |
| `--backup "<cmd>"` | none | The local backup player command (no `{url}`: it needs no internet). Example: `--backup "node scripts/ops/backup-player.mjs /srv/backup-music"`. The option cannot carry a quoted value, so a backup player with quoted arguments is set through the `CR_BACKUP_PLAYER` environment variable of `backup-player.mjs` instead. |
| `--backup-after N` | 60 (1 to 86400) | Seconds of downtime (player dead, hung, or stream silent or unavailable) before the backup is started. The main player is stopped at that moment, so the two never play together. |
| `--return-after M` | 30 (1 to 86400) | Seconds the STREAM must have been healthy (reachable and not silent) before the backup is stopped and the main player is started again. After the return the main player gets `--backup-after` seconds to prove itself. |

```bash
npm run venue-watchdog -- https://radio.example.edu/listen/college_radio/radio.mp3 \
  --player "ffplay -nodisp -autoexit -loglevel error -rw_timeout 10000000 {url}" \
  --hang-after 30 --silence-after 20 \
  --backup "node scripts/ops/backup-player.mjs /srv/backup-music" --backup-after 60 --return-after 30
```
The log lines `BACKUP_START` and the return line say when the backup took over and when the main player came back. Alerts (DOWN, RECOVERED) are as above.

### Local backup player: `node scripts/ops/backup-player.mjs <folder> [--player "<command with {file}>"] [--shuffle] [--ext mp3,wav,...]`
Loops a folder of audio files forever with no internet. The folder is re-read before every pass (files can be added or removed while it runs); an empty or unreadable folder is retried every 5 s; a file that fails in under 1 s is skipped; if every file in a pass fails quickly it waits 3 s before the next pass so a broken folder or sound device cannot spin the CPU. Default player `ffplay -nodisp -autoexit -loglevel error {file}` (needs ffplay on the receiver PC); the player command can also come from `CR_BACKUP_PLAYER`. SIGTERM or SIGINT stops it (exit 0); exit 2 is a usage error. **It does not play Control Room announcements.** Only music or messages you cleared for public playing may be in the folder (`docs/LICENSING_CHECKLIST.md`). Tests: `npm run test:ops-venue-backup`.

### Database and backup check: `npm run db-backup-check -- --backup-dir <dir>` (one-shot, for cron or a systemd timer; session 27)
Is the database reachable, and is the NEWEST backup recent, intact and not empty? It does **not** restore anything.
```bash
npm run db-backup-check -- --backup-dir /srv/cr-backups --max-age-hours 26 --json
npm run db-backup-check -- --backup-dir /srv/cr-backups --skip-db        # monitoring host that cannot reach the database
CR_MONITOR_WEBHOOK=https://hooks.example.edu/xyz npm run db-backup-check -- --backup-dir /srv/cr-backups
```
- **Checks:** (1) database: SQLite opens read-only and `PRAGMA quick_check` says ok, or PostgreSQL answers `SELECT 1` within 10 s (uses `DATABASE_URL`/`DATA_DIR` like the backup script, or `--database-url` / `--data-dir`); (2) a `cr-backup-<UTC time>` directory exists in `--backup-dir` (other names are ignored; only the newest is judged, so an old good backup never hides a bad new one); (3) `manifest.json` is valid and its `created_at` is younger than `--max-age-hours` (default 26) and not in the future; (4) `SHA256SUMS` lists the database file, `audio.tgz` and `manifest.json`, names nothing outside the directory, and every checksum matches; (5) the tables in `--core-tables` (default `users,schema_migrations`) have at least one row in the manifest.
- **Exit codes:** 0 OK; 1 a check failed (database down, no backup, stale, damaged, empty); 2 usage error; 3 the check itself could not run. A backup whose manifest records announcement rows without audio gives a warning line, not a failure.
- **Webhook** as for the stream monitor (`--webhook`, `CR_MONITOR_WEBHOOK`, `--webhook-on-ok`; one retry; a failed webhook never changes the exit code). It alerts on every failing run (no de-duplication). URLs and the database password are masked in output.
- **Limits:** it proves the backup files are intact and recent, not that they restore on another machine (`npm run restore`, by hand, does that) and not that an off-server copy exists. It cannot tell whether the data in a backup is the right data, only that the core tables are not empty. If it runs on the same host as the backups, a dead host sends no alert (use an external check for that).
- **What was run:** `npm run test:dbcheck` (SQLite) and `npm run test:dbcheck:pg` (PostgreSQL 16 from Ubuntu apt): 54 and 55 checks. Real backups made by `backup.mjs` from a database created by the real app code, then damaged on purpose: stale, future-dated, unreadable date, flipped byte in database or audio, deleted files, missing or malformed `SHA256SUMS` (including a path outside the directory and an unlisted file), invalid manifest, empty core tables (also a real database with no users), newest-versus-older directory choice, missing folder, database missing or garbage, PostgreSQL unreachable or wrong password (password not printed), webhook sent, not sent, from the environment, answering 500, unreachable.

### Server metrics, website availability, CDN spend and scheduled backup (built after session 27; replaces the "no script" decision of that session)
Four more one-shot tools in `scripts/ops/`, same shape as the stream monitor: exit codes 0 OK, 1 a threshold was breached, 2 usage error, 3 could not measure or run; optional webhook (`--webhook` or `CR_MONITOR_WEBHOOK`, `--webhook-on-ok`, one retry, a failed webhook never changes the exit code); nothing is stored; no de-duplication (every failing run alerts). Each has a header comment listing every option.
- **`host-check.mjs`** (`node scripts/ops/host-check.mjs --disk-path /opt/cr --disk-path /srv/cr-backups --net-iface eth0 --listen 3000`): CPU load per CPU (`--load-max`, default 2, window 1, 5 or 15 min), available memory (`--mem-min` percent, default 10), free disk per volume (`--disk-min` percent, default 15), a network interface that must be up and below an error/drop rate (`--net-iface`, `--net-err-max`), and TCP ports that must be listening on this host (`--listen`). Linux only (`/proc`, `/sys`, statfs). `--root DIR` reads a saved copy of `/proc` and `/sys`, which is how the tests run. A dead host sends nothing: an external uptime check is still needed.
- **`site-check.mjs`** (`--url site=https://radio.example/ --url control-room=https://cr.example/api/health --contains site=TEXT --slow-ms 5000`): is each address up, with the right status (`--expect-status`, default 200), containing the expected text, and answering within `--slow-ms`. One extra try before a failure counts (`--retries 1`). A refused connection, a timeout or a bad certificate is DOWN. Run it from somewhere other than the server it watches. `--urls-file` takes one `NAME=URL` per line.
- **`cdn-spend.mjs`** (`--file usage.csv --budget 50 --alert-pct 80`): reads a usage or billing EXPORT (CSV or JSON) from any provider, totals the month (UTC, `--month YYYY-MM`) and alerts at `--alert-pct` of the budget (exit 1). It never calls a provider API. Exit 3 when the file cannot be read, columns are not found, no rows exist for the month, or (current month only) the newest row is older than `--max-stale-days` (default 3), so a stuck export does not look like a low bill. It reads whatever file you give it: real provider billing was not tried. The CDN's own spending alert and cap should still be switched on.
- **`scheduled-backup.mjs`** (`--out /srv/cr-backups --keep 14 --copy-to /mnt/offsite/cr-backups --dest-keep 30`): makes a backup (as `npm run backup`), re-reads it (manifest, `SHA256SUMS`, core tables not empty), copies it to a SECOND location, verifies the copy by checksum, then prunes old local backups. The second location is a directory on another disk or mounted share, an rsync-over-ssh target (`user@host:/path`, key login only), or `rclone:REMOTE:PATH`. Without `--copy-to` it says on every run that a single copy on the same machine is not a safe backup. Retention is skipped whenever the backup, its check or the copy failed, so a bad night never deletes the last good backups; directories not named `cr-backup-<UTC>` and incomplete backups are never touched. Exit 3 also when another run is still going or rsync/rclone is missing.

**Scheduling.** `deploy/systemd/` holds a `.service` and `.timer` for each tool (`cr-backup`, `cr-db-check`, `cr-host-check`, `cr-site-check`, `cr-stream-monitor`, `cr-cdn-spend`): every 5 minutes for host, site and stream checks, 02:30 for the backup, 07:00 for the CDN export, 08:00 for the database and backup check. `deploy/cron/cr-ops` is the same set as one `/etc/cron.d` file for a host without systemd timers; **use one of the two, not both.** Both read secrets (`CR_MONITOR_WEBHOOK`, database settings) from `/etc/cr/ops.env` (mode 600, owner `cr`). Placeholders to change before use: `/opt/cr`, `/srv/cr-backups`, `/mnt/offsite`, the `*.example.invalid` addresses, the user `cr` and the interface name `eth0`. A failing run shows as a failed unit (`systemctl --failed`, `journalctl -u cr-host-check`) and sends the webhook. Tests: `npm run test:ops-monitoring` (host, site and CDN checks) and `npm run test:ops-scheduled-backup`; the tests also check the timer schedules with `systemd-analyze calendar`. The count reported by `test:ops-scheduled-backup` (47 against an expected 46) is still unexplained.

**Still true:** the CDN is NOT chosen. Bunny CDN is RECOMMENDED, NOT CHOSEN, NOT TRIED (original estimate of about 1.4 TB for 1,500 listeners x 8 h x 4 days at 64 kbps). Before choosing it, check with the vendor the current price per GB for Asia/India, the caching rules for HLS segments and playlists (`../college-radio/docs/HLS_AND_CDN.md`), whether a spending alert or hard cap exists, and that the college can own the account and pay.

### What was run
- `npm run test:ops-monitor`: **24 checks PASS** against a real local Icecast 2.4.4 (Ubuntu apt) with real ffmpeg sources: tone (exit 0), fully silent (1), tone then silence (1, start time reported), 1 s dropout under a 3 s threshold (0), missing mount (3), source killed mid-sample (3), Icecast down (3), usage errors (2), webhook sent / not sent / on-ok / answering 500 with retry / unreachable / from the environment variable with the URL not printed.
- `npm run test:ops-watchdog`: **32 checks PASS** against the same local Icecast, an ffmpeg "player" and a local webhook receiver: usage errors; running without alert and credentials masked; source killed (DROP, back-off 1/2/4 capped, exactly one DOWN, no repeat); source restored (new player, exactly one RECOVERED); player SIGKILLed (restarted in about 1.5 s, no alert); SIGTERM (exit 0, no orphan player); webhook answering 500 (watchdog survives); webhook from the environment.
- Both are wired into `package.json` (`test:ops-monitor`, `test:ops-watchdog`) and `scripts/session14-tools/steps.txt` (labels `cr:ops-monitor`, `cr:ops-watchdog`; `matrix.sh` records SKIP when `icecast2` or `ffmpeg` is not installed), as is backup (`test:backup`, `test:backup:pg`). Re-run in session 24 (D4): 22 and 32 PASS, also through `matrix.sh`.

### NOT VERIFIED (monitor, watchdog)
- Anything on AzuraCast 0.23.7, icecast-kh, HLS or HTTPS streams (the tests used plain HTTP Icecast 2.4.4 on localhost).
- The watchdog with ffplay, VLC, Mopidy or any real player; on a real venue receiver (Raspberry Pi and so on); under systemd; across reboots or network changes on such a device.
- The monitor on a real network with real latency; the silence threshold (-50 dB, 5 s) is a default that has not been tuned against the real station, real music or real speech gaps.
- Cron and systemd examples above; alert delivery to a real chat or e-mail service (only a local receiver was used); who receives alerts and who answers them (an owner decision).
- Long-run behaviour (days), clock changes, many streams from one machine.

## Upgrading
Back up, replace the code, `docker compose up -d --build`. Migrations apply automatically; there are no down-migrations.

## First deployment checks
1. `docker compose ps`: all three healthy.
2. `curl -s http://127.0.0.1:3000/api/health` shows `"status":"ok"`.
3. Sign in over HTTPS; upload an audio file; activate it; trigger it; it completes (simulated).
4. `docker compose restart` and confirm the account, file and log are still there.
5. `docker compose ps` shows no published 8099.

## Reverse proxy hardening (TRACE/TRACK blocked; session 13: tested with apt nginx, NOT with Docker)
- **Only pass these methods: GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS.** On Next 16.5.1 a `TRACE` request makes any route of either app answer a generic 500 and log a stack trace (the framework cannot build a Request for that method, and middleware cannot help). Nothing is echoed or leaked and the server keeps running, but the proxy must refuse these methods. Files: `deploy/nginx/block-methods.conf` (include it in every `server { }` that proxies to an app; anything outside the list, in any letter case, gets `405` with an `Allow` header) and `deploy/nginx/control-room.conf` (a complete example server: `Host` kept as the browser sent it, `X-Forwarded-For` overwritten with the client address, `X-Forwarded-Proto`, upload limit 12 MB). The same files serve the public website with another upstream.
- Optional compose service: `docker compose --profile proxy up -d` starts `nginx:1.27-alpine` with those two files on `127.0.0.1:8080` (plain HTTP: add TLS in `control-room.conf` or put another TLS proxy in front, see the comments in the file), then set `TRUST_PROXY=true`.
- **What was run:** `npm run test:proxy` (after `npm run build` here and in `../college-radio`) starts the real built control room and the real built website behind **nginx 1.24.0 from Ubuntu apt**, plus a recording stand-in upstream: 24 checks. Direct TRACE = 500 on both apps (documented limit, visible in their logs); through nginx TRACE/TRACK in 6 letter cases and PROPFIND, MKCOL, LOCK and FOO = 405 with the `Allow` header, the stand-in upstream received 0 requests and the real apps' logs did not grow; GET, HEAD, POST, PUT, PATCH, DELETE and OPTIONS reach the upstream with method, path, query and body intact; a 13 MB body gets 413; the upstream receives the `Host` header exactly as sent (login works with a matching `Origin`, also with a custom Host, and a foreign `Origin` is still refused 403; the website song request likewise); a client-supplied `X-Forwarded-For` is replaced, so spoofed addresses do not get past the per-visitor song-request limit.
- **Not run:** the Docker `proxy` service and the `nginx:1.27-alpine` image (the registry is blocked: HTTP 403 from the sandbox proxy), TLS termination, HTTP/2, a second proxy in front, and any proxy other than nginx. If you use Caddy, Apache or a cloud load balancer, make it refuse the same methods and preserve `Host`; that was not tested.
- The first run of the test found a defect in the config as written in session 12: nginx 1.24 rejects `add_header` inside a server-level `if`, so the file failed `nginx -t`. It is fixed (named location through `error_page 405`); this is why untested config should not be trusted.
- Do not publish port 8099 (the Liquidsoap control port binds 0.0.0.0, see docs/LIQUIDSOAP.md). Session 10 added a token-compare and failure lock inside the script, but it cannot narrow the bind; networking does.
- The public website's HLS listening and CDN rules (playlist TTL 1-2 s, segments about a minute, CORS, no cookies) are in `../college-radio/docs/HLS_AND_CDN.md`. AzuraCast HLS was not run.

## TLS termination (session 36; nginx 1.24 with a SELF-SIGNED certificate only)
- File: `deploy/nginx/control-room-tls.conf` (port 80 redirects with 301 to HTTPS; port 443 uses `listen 443 ssl http2;`, TLS 1.2 and 1.3 only, no session tickets, HSTS `max-age=31536000`, the same blocked methods as `control-room.conf`). Put the certificate at `/etc/nginx/tls/fullchain.pem` and the key at `/etc/nginx/tls/privkey.pem` (key readable by root only). Start HSTS with a small `max-age` while you test a new certificate.
- **Why HTTPS is required in production:** the app sets its session cookie with `Secure; HttpOnly; SameSite=Lax` whenever `NODE_ENV=production` (`src/lib/adapters/authentication.ts`). A browser does not keep a `Secure` cookie from a plain `http://` address (the exception is `localhost` and `127.0.0.1`, which browsers and curl treat as trusted), so on an ordinary host sign-in works only behind this kind of TLS proxy. Set `TRUST_PROXY=true` in the app only because the proxy overwrites `X-Forwarded-For`.
- Test: `npm run build` then `npm run test:tls` (needs nginx, openssl and curl; row `cr:tls` in `steps.txt`): 19 checks passed in session 36. Over HTTPS sign-in works and an authenticated call answers 200, without the cookie 401, logout ends the session, a foreign Origin gets 403, TRACE 405, HSTS is sent, TLS 1.1 is refused, 1.2 and 1.3 are accepted, HTTP redirects to HTTPS, and the self-signed certificate is refused unless trusted. The check that the cookie does not stick over plain HTTP uses a non-local host name because curl and browsers trust 127.0.0.1.
- Not tried: a real certificate (Let's Encrypt or the college's), a browser, Docker, HTTP/2 behaviour beyond the handshake, a second proxy in front.

## PostgreSQL behind PgBouncer (session 36; local only, NOT Supabase)
Ten PostgreSQL suites (parity, smoke, backend, worker, website, library, random, health, admin, crossproc) ran through a local PgBouncer 1.22.0 in both session mode and transaction mode: every run exit 0 (the Piper suite was skipped, no Piper in the sandbox). The table, the configuration files (`scripts/session36-tools/pgbouncer/pgb-session.ini`, `pgb-transaction.ini`) and the runner (`run-suites.sh session|transaction`) are described in `docs/SUPABASE_NOTES.md`. What it means: the app does not rely on session-level state, so a transaction pooler is not expected to break it, but the backup script still needs a direct connection (`pg_dump`/`pg_restore`). Supabase itself, its TLS settings, role and connection limits were never tried.

## Load test results (session 16 and 36; local rig, not a CDN or AzuraCast test)
Full tables, the method and the limits are in `../college-radio/docs/LOADTEST.md`. Short version for planning: on one 1-CPU, 4 GB sandbox running the generator, nginx, the website, ffmpeg and a mock AzuraCast together, 300 simulated listeners had 0 failures, 1,000 had 0 failures but the generator was flagged saturated, 2,000 HLS-only listeners had 0 failures (59,170 requests, about 315 Mbit/s), 2,000 now-playing-only listeners had 0 failures (p95 936 ms), and the full mix at 2,000 failed 12.56% (all now-playing 5 s timeouts) while the single CPU was saturated, so that run says nothing reliable about the website. The design ceiling of 15,000 through a CDN with HLS is not something this measured; a real audience depends on the AzuraCast host, the uplink and the CDN.

## Server firewall (session 39; `ufw` rules NOT tried on any server)

This section is written from the code, the compose files and `deploy/nginx/*.conf`. Nothing in it was run on a real server: no `ufw` command was executed, and no port was scanned from outside. Where a fact comes from outside this repository it is marked **(outside the repo)** and must be checked against the product's own documentation.

### Ports, from the code and config files
| Port | What | Where it comes from | Who should reach it |
|---|---|---|---|
| 22/tcp | SSH (not part of the apps) | the server itself | Administrators only, from known addresses |
| 80/tcp, 443/tcp | nginx in front of the Control Room (and of the public website if it runs on the same host) | `deploy/nginx/control-room-tls.conf`: port 80 answers 301 to HTTPS, port 443 is `ssl http2` | The Control Room has its own sign-in. Staff on the campus network or VPN is the narrowest choice; open to the internet only if staff sign in from home. The public website needs 80/443 open to everyone |
| 8080/tcp | plain-HTTP example listener | `deploy/nginx/control-room.conf`; compose `proxy` profile publishes it on `127.0.0.1` | Nobody from outside. Do not open it (plain HTTP cannot keep the `Secure` session cookie) |
| 3000/tcp | Control Room app (`next start`) | compose `app` publishes `${APP_BIND:-127.0.0.1}:${APP_PORT:-3000}:3000` | Only nginx on the same host. Keep `APP_BIND=127.0.0.1` |
| 3000/tcp (website) | public website (`next start` default) | `college-radio/package.json` `"start": "next start"` sets no port | Only nginx. If it shares a host with the Control Room it needs a different port (`next start -p <PORT>`), because both default to 3000 |
| 5432/tcp | PostgreSQL | compose `postgres` service has **no** `ports:` line, so it is reachable only on the compose network | Only the app and worker. If PostgreSQL runs on another host or is Supabase, only the app host(s). Never the internet |
| 6432/tcp | PgBouncer | only used in the session 36 test (`127.0.0.1:6432`); not part of the compose files | Only the app host, and only if you deploy it |
| 8099/tcp | Liquidsoap control port: announcement routes and the emergency routes (`cr_port` in `liquidsoap/cr-routing.liq`) | `docs/LIQUIDSOAP.md`: the script cannot narrow the bind, Liquidsoap listens on 0.0.0.0 | Only the app and worker. **Never publish it.** Two tokens protect it, but networking is the real barrier |
| 8000-8499/tcp | Icecast mounts of the stations | `docs/LIQUIDSOAP.md`: "AzuraCast's compose maps Icecast ports 8000-8499" | The public stream's port: listeners (or only the CDN origin addresses if a CDN is used). The `/pa` mount: only the venue receiver's address or the campus network |
| 80/443, 2022/tcp and others | AzuraCast web, SFTP | **(outside the repo)** AzuraCast's own documentation | Check there; not verified here |
| none (outbound only) | venue receiver PC, `venue-watchdog.mjs`, `backup-player.mjs`, `stream-monitor.mjs`, `site-check.mjs`, `cdn-spend.mjs`, `host-check.mjs` | none of these scripts opens a listening socket (`host-check` only reads `/proc` for listening ports) | The receiver needs to reach the Icecast host and port outbound. It needs no inbound port |

Ports 8097 (test Icecast), 8098 (test live input) and 8099 in `liquidsoap/test.liq` are used by the test harness only. Production does not use 8097 or 8098.

### `ufw` rules (placeholders: replace every `<...>`; NOT tried on a real server)
Order matters: allow SSH **before** `ufw enable`, and keep a second SSH session open while you do it.
```
# 0. Look first. Note the SSH port actually in use (22 unless changed) and what already listens:
sudo ss -ltnp
sudo ufw status verbose

# 1. Defaults: refuse anything not listed, allow the server's own outbound traffic
sudo ufw default deny incoming
sudo ufw default allow outgoing

# 2. SSH first (use your real port if it is not 22). `limit` also slows repeated failed logins.
sudo ufw limit from <ADMIN_ADDRESS_OR_CIDR> to any port 22 proto tcp

# 3. Control Room (staff): narrowest choice first
sudo ufw allow from <CAMPUS_OR_VPN_CIDR> to any port 443 proto tcp
sudo ufw allow from <CAMPUS_OR_VPN_CIDR> to any port 80 proto tcp      # only so the 301 redirect works
# open to everyone instead only if you must: sudo ufw allow 443/tcp

# 4. Public website, if it runs on this host
sudo ufw allow 80,443/tcp

# 5. Icecast: the public stream, and the PA mount for the venue only (ports are examples inside 8000-8499)
sudo ufw allow <PUBLIC_STREAM_PORT>/tcp                                  # or from <CDN_ORIGIN_CIDR> only
sudo ufw allow from <VENUE_ADDRESS_OR_CIDR> to any port <PA_STREAM_PORT> proto tcp

# 6. Liquidsoap control port: ONLY if the app runs on a different host from AzuraCast AND the port is reachable at all
sudo ufw allow from <APP_HOST_ADDRESS> to any port 8099 proto tcp

# 7. PostgreSQL on a separate database host: only the app host
sudo ufw allow from <APP_HOST_ADDRESS> to any port 5432 proto tcp

# 8. Review what will be applied, then enable
sudo ufw show added
sudo ufw enable
sudo ufw status numbered
```
Roll back: `sudo ufw disable` (from the open SSH session, or from the provider's console). Deleting one rule: `sudo ufw delete <number>`.

After enabling, check from a machine **outside** the allowed ranges that the ports in the table above are closed (for example `nc -vz <SERVER> 5432` and `nc -vz <SERVER> 8099` should fail) and from an allowed one that 443 and the stream work. This check was not done.

### Docker-published ports can bypass `ufw` (UNTESTED here: no Docker was available)
Docker adds its own `iptables` rules for published ports, and those are widely reported to be evaluated before the rules `ufw` manages, so a `ports:` line can expose a container even when `ufw` says the port is denied. This was **not** tried in this project. What follows is a list of things to verify, not a recipe:
- Prefer not publishing at all. The compose files publish the app and the optional proxy on `127.0.0.1` by default; keep `APP_BIND` and `PROXY_BIND` at `127.0.0.1`, publish no PostgreSQL port, and publish no 8099 (`docker-compose.azuracast.yml` uses a private `--internal` network for it).
- Check what is really published, whatever `ufw status` says: `docker compose ps --format '{{.Ports}}'` and `sudo ss -ltnp`. A line such as `0.0.0.0:5432->5432` means it is open to the network.
- AzuraCast publishes several ports (see the table, **outside the repo**). To limit them you would have to change what its compose publishes or add rules in Docker's `DOCKER-USER` chain. The exact rules, and whether they survive a Docker or `ufw` restart, were not tested.
- Setting `"iptables": false` for Docker is sometimes suggested, but it breaks container networking unless you replace those rules yourself. Not tried, not recommended here.

## Emergency output: settings for deployment (session 37)
Optional and OFF by default. To use it: choose a second token of at least 16 characters (different from `LIQUIDSOAP_CONTROL_TOKEN`), set `LIQUIDSOAP_EMERGENCY_TOKEN` in `.env` (it is passed through by `docker-compose.yml`), include `liquidsoap/cr-emergency.liq` after `cr-routing.liq` in the Liquidsoap script, wrap the PA source with `cr_emergency_wrap(...)`, and give Liquidsoap `CR_EMERGENCY_ENABLED=1` and `CR_EMERGENCY_TOKEN` with the same value. Production start refuses a token shorter than 16 characters or equal to the control token. Then an administrator chooses the clip and switches it on in the Control Room. Steps, safeguards, tests and limits: `docs/EMERGENCY_OUTPUT.md`. Never tried on a real PA or in a real AzuraCast.

## NOT VERIFIED (session 37, task 8 additions)
- The new deploy files and tools (`host-check`, `site-check`, `cdn-spend`, `scheduled-backup`, `deploy/systemd`, `deploy/cron`) were run only by their tests on this build machine, never under a real systemd or cron, on a real server, with a real off-site target, a real CDN export or a real webhook receiver.
- TLS was tested with a self-signed certificate, curl and nginx 1.24 only. PgBouncer was local and is not Supabase. The load test used one CPU, a mock AzuraCast and no CDN.
- The emergency output deployment steps were exercised only in the test harness.

## NOT VERIFIED (session 27 additions)
- `db-backup-check` ran only against local SQLite and PostgreSQL 16 and backups made here; never against the real server, a real backup store, a real schedule (cron/systemd lines are examples, not run), a database of realistic size, or an off-server copy. The default 26 h limit and the default core tables are untuned guesses.
- Server-metrics and CDN-spend choices are documents only. No CDN was contacted; no price, cache rule, alert or cap was checked; no billing was read.
- Everything in the sections above that earlier sessions marked as not verified stays so.

## NOT VERIFIED (session 29)
Docker, AzuraCast, Liquidsoap routing, Piper, Supabase, a CDN, a real PA or venue, and image optimisation against a real public AzuraCast host. The 15 December 2026 Next.js security patch was not yet published.

## NOT VERIFIED (session 39 additions)
- The firewall section: no `ufw` rule was run, no port scan was made, no real server was used. The port list is taken from compose files, nginx files, `liquidsoap/test.liq`, `docs/LIQUIDSOAP.md` and the scripts' source; the AzuraCast ports are not from this repository. Docker's interaction with `ufw` was not tested at all.
- The `Connection: close` change in `liquidsoap/cr-routing.liq` was tested only with Liquidsoap 2.4.5 in the local test harness, not with AzuraCast's own copy of Liquidsoap.

NOT VERIFIED

## Desk microphone settings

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
