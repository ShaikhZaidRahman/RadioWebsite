# Monitoring beyond the stream monitor and venue watchdog: DESIGN (status, corrected session 37: ALL THREE scripts are BUILT)

Owner answer, session 26 (plan 9.3): scripts here for **server metrics**, **CDN spend** and **database and backup completion**. (Original text from session 26.)

## Status (corrected in session 37)
Originally (session 27) only script 2 was built and scripts 1 and 3 were left to the hosting provider and the CDN. **That is no longer true.** All three exist: **1 `host-check.mjs`** (`scripts/ops/host-check.mjs`; CPU load, memory, disk, network interface, listening ports; tests in `npm run test:ops-monitoring`), **2 `db-backup-check.mjs`** (`npm run test:dbcheck`, `:pg`) and **3 `cdn-spend.mjs`** (built as option (b) below: it reads a usage or billing export from any provider; it does not call a provider API and no CDN is chosen). Two more tools were added: `site-check.mjs` (availability of the website and the Control Room) and `scheduled-backup.mjs` (backup, check, copy to a second location, prune). Usage, options and the `deploy/systemd` and `deploy/cron` schedules are in `docs/DEPLOY.md`. Differences from the design text below: `db-backup-check` reads freshness from the manifest `created_at` (not the folder name), its default core tables are `users,schema_migrations`, and exit code 3 means the check itself could not run; `host-check` also checks a network interface and listening ports and can replay a saved `/proc` with `--root`.

## Shared shape (same as `scripts/ops/stream-monitor.mjs`)
One-shot plain `.mjs` scripts for cron or a systemd timer. Exit 0 OK, 1 threshold breached, 2 usage, 3 could not measure. Optional webhook (`--webhook` or env), same JSON payload style, one retry, a failed webhook never changes the exit code. Secrets never printed. **No database migration**: the scripts hold no state; "alert on every failing run" as for the stream monitor (de-duplication stays out of scope). So parity needs no change; tests run in `scripts/` with the same local test kit.

## 1. `host-check.mjs` (server metrics)
Reads from the host it runs on: disk free % on `DATA_DIR` and the database volume, memory available, load average per CPU, optionally "is process/port X listening" (app, worker, Icecast). Linux `/proc` and `statfs`; Windows/macOS unsupported. Thresholds as options (`--disk-min 15`, `--mem-min 10`, `--load-max 2`). Test: thresholds exercised with a fake `/proc` root option and a real temp filesystem; real values only checked for "runs and parses".
Limit: it sees only its own host; a dead host sends nothing (needs an external check, which is the hosting provider's or the monitor's host).

## 2. `db-backup-check.mjs` (database and backup completion)
(a) Database reachable: SQLite opens read-only and `PRAGMA quick_check`; PostgreSQL `SELECT 1` with timeout, using the app's `DATABASE_URL`. (b) Backup completion: newest `cr-backup-<UTC>/` in a backup folder is younger than `--max-age-hours`, `manifest.json` exists, `SHA256SUMS` verifies (reuse `backup-lib.mjs`), and the row counts are not zero for core tables. It does not restore. Test: real backups from the existing backup test helper; stale, corrupted, empty and missing-folder cases.
Limit: proves the backup files are intact, not that they restore on another machine (that is `restore.mjs`, run by hand). Off-server copy is not checked.

## 3. `cdn-spend.mjs` (CDN spend): BUILT as option (b); the provider is still NOT chosen
This depends on the provider, which is not chosen (HANDOFF open decisions). Each CDN has its own billing API and credentials; writing it blind would be untestable here (no network access to billing APIs). Options: (a) wait until the provider is named, then write one adapter and test against recorded sample responses only; (b) a provider-neutral script that reads a CSV/JSON usage export and compares to a monthly budget; (c) leave it to the provider's own budget alerts. Recommendation was (c) now, (b) if the provider has no alerts. Option (b) was built; use the provider's own alert and cap as well (c). Either way real billing is UNVERIFIED.

## Questions for approval
1. Approve scripts 1 and 2 as designed? 2. For 3, which option and which CDN? 3. Where do these run and who gets alerts (still an owner decision)?


## NOT VERIFIED
All three scripts ran only in their tests (local SQLite/PostgreSQL 16, a saved or fake `/proc`, example export files). No threshold is tuned. Nothing ran on a real server, CDN or backup store.

NOT VERIFIED
