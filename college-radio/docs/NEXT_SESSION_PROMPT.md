# Prompt for session 39

Attached: the session 38 zip of both apps (`cr` = Control Room, `college-radio` = public website). Read the session 38 block at the top of `cr/HANDOFF.md` first. Everything that was built is DONE (tasks 3 to 8). The final matrix WAS run in session 38: second run 61 rows, 59 PASS, 2 SKIP (Piper), 0 FAIL. Check every item against the code before building; if something exists, say so and do not rebuild it.

## Pins (unchanged)
Next.js 16.5.1, AzuraCast 0.23.7, Liquidsoap 2.4.5 (official noble .deb from the GitHub release v2.4.5, SHA-256 `1e0233bf152baffdaa0fb61d8c86d4879cab440d5310711242897b9bc739b943`; apt alone gives 2.2.4, which is wrong), bundled Icecast, Node 22.13+.

## Rules
One-line plan, then build without stopping for questions; take the safest default and record it in HANDOFF. Excluded: Docker, AzuraCast install, paid services, real accounts, real hardware, anything needing a person's approval. Database changes: matching SQLite and PostgreSQL migrations numbered from 012 (011 exists), parity must pass. New routes use `guard(permission)`, validate input, write to the audit log; do not loosen forced-announcement rules. Never weaken or delete a test; explain any test change. Production must never enable `images.dangerouslyAllowLocalIP`. Do not edit `FIRST_DEPLOY_RUNBOOK.md`. Report real exit codes. Every changed document ends with "NOT VERIFIED". Long tests: timeout of at least 300 s, in the background with a log; do not use `pkill -f` with a pattern in your own command line. Next route files may only export HTTP method handlers and route config.

## Setup
`apt-get update`; install nginx icecast2 ffmpeg pgbouncer rsync postgresql-16; install Liquidsoap 2.4.5 from the GitHub .deb (curl works in bash; check the SHA-256); `pg_ctlcluster 16 main start` (check `pg_lsclusters` before the matrix and again if every `:pg` row fails in seconds: PostgreSQL stopped once in session 38); `su postgres -c "psql -c \"CREATE ROLE cr LOGIN SUPERUSER PASSWORD 'crtest'\""`; `npm ci` in both apps. Website has no `typecheck`: use `npm run lint`. `PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright`. Before any test that starts Liquidsoap or Icecast: `pgrep -a liquidsoap; pgrep -a icecast` must be empty. Run `npm run build` in `cr` before `test:library` and `test:security`.

## Step 0 (short)
typecheck (cr), `npm run lint` (website), `npm run test:parity` (11 migrations, 21 tables expected).

## Build (all optional; nothing required is left)
- Done in session 38: the Emergency page browser test (`test:emergency:browser`) and `cr-emergency.liq` in the AzuraCast harness. Still open: a browser test for the task 4 controls and the library pages.
- Real footer Instagram/YouTube URLs (needs them from the owners).
- The `test:ops-scheduled-backup` count (47 against an old note of 46) is deterministic and passes; the origin of the old 46 stays unexplained.
- If you change anything, re-run the matrix: `cd cr; BUDGET=100 STEP_TIMEOUT=300 bash scripts/session14-tools/matrix.sh` until ALL DONE (a clean run takes about 20 minutes; it is resumable through `/tmp/cr-matrix/results.tsv`).

## Finish
Status per task, test results (passed, failed, skipped), what is unverified, a new session block in `cr/HANDOFF.md`, a new `docs/NEXT_SESSION_PROMPT.md`, one zip of both apps (no `node_modules`, `.next`, `.next-e2e`, data, `.env`, logs, `tsbuildinfo`) with its SHA-256.

## Carried over for the owners (do not block on these)
Alert address, administrator and maintainer names, CDN choice, Supabase connection, Hindi voice listening test (and pronunciation dictionary entries for Hindi names), music licensing, `images.maximumRedirects`, running the schedule against a real AzuraCast 0.23.7, the 80% CDN alert level, a real off-site backup target (ssh or rclone), who receives alerts, confirm the session 35 defaults (presets hold a destination only; an event day with no eligible clip plays nothing; expiry date is the last day it may play, in the station time zone), open an exported audit CSV in the spreadsheet program the station uses.
Emergency output: rehearse on the real PA with nobody in the venue; record and approve the clip wording (English and Hindi); decide who holds the forced-announcement permission; confirm they want it switched on at all (it is OFF by default); decide whether the venue needs a certified system instead.

## NOT VERIFIED
Everything ran in one sandbox with simulated backends or local Liquidsoap, Icecast and nginx. Not tried on a real PA, a real AzuraCast, real systemd or cron, a browser clicking the Emergency page, or Supabase. The 2,000-listener full-mix load run still failed 12.56% on a single saturated CPU (session 36). Piper tests were skipped (no voice).

NOT VERIFIED
