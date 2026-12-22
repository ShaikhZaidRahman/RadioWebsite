# Background queue worker

The queue and the schedule are advanced by a **server-side worker**, not by signed-in pages. Nothing needs to be open in a browser.
Code: `src/lib/worker.ts` (loop + lease), `src/lib/adapters/announcement.ts` (`advanceQueue`), `src/instrumentation.ts` (embedded start), `scripts/worker.ts` (standalone).

## Modes (`WORKER_MODE`)
| Mode | What runs the worker | Use |
|---|---|---|
| `embedded` (default) | The Next.js server process starts it at boot via the instrumentation hook | `npm run dev`, single-process `npm start` |
| `external` | You run `npm run worker` as its own process; the app does not | Production / docker-compose (item F) |
| `off` | Nothing. Queued items stay pending | Maintenance. The header shows a red "QUEUE WORKER OFF" badge |

If no worker has a fresh heartbeat the header shows **QUEUE WORKER NOT RUNNING: ANNOUNCEMENTS WILL NOT ADVANCE**.
`/api/station` returns `worker: { mode, running, lastBeatAt }`, and so does the public `/api/health` (docs/DEPLOY.md). Running several workers (or embedded + external) is safe.

## How it avoids double-firing
1. **Lease**: table `worker_lease`; one atomic upsert grants it to one holder, TTL `WORKER_LEASE_MS` (30 s), renewed every tick and re-checked right before anything is sent. A second worker stands by and takes over when the lease expires or is released (SIGTERM releases it immediately).
2. **Compare-and-set on every state change** (`UPDATE ... WHERE status = <expected>`): claiming an item (pending to playing), cancelling it, completing it and failing it each succeed for exactly one process. Cancel racing with the worker returns a clear 409.
3. **Schedule to queue is one transaction** (`queueFromSchedule`): the entry becomes `queued` and its queue item exists, or neither happens. Audit lines are written only by the process that won the change.
4. **Claim before send**: the item is marked `playing` first, then sent. Liquidsoap ignores a repeated item id (`duplicate ignored`), so a re-send is harmless.

## Restart and crash behaviour (reconciliation)
| Situation | Result |
|---|---|
| Worker killed after claiming an item but before the engine acknowledged it (`dispatched_at` empty) | The next worker re-sends it once, logged as `recovered`. If the claim is older than `WORKER_PENDING_MAX_AGE_SEC` it is failed ("too old"), not broadcast late |
| Pending item waited longer than `WORKER_PENDING_MAX_AGE_SEC` (300 s) because nothing was running | Failed as **Expired**, not broadcast |
| Schedule entry found more than `WORKER_SCHEDULE_MAX_LATE_SEC` (300 s) late | Marked skipped, logged with status **missed**, not fired |
| Leader killed with `kill -9` | A standby takes over after the lease expires (up to `WORKER_LEASE_MS`); logged as a takeover |
| Liquidsoap restarted while an item was playing | It has no record: the item is failed with "Liquidsoap has no record ... may or may not have played" |

**What is persisted and what is not.** The app's database is the source of truth for every item and now survives worker restarts. Liquidsoap still keeps per-item state only in memory; this was *reconciled* (honest failure on loss, safe re-send of unacknowledged items) rather than persisted inside Liquidsoap. A newly started worker does not replay items Liquidsoap may already have played.

## Settings
`WORKER_MODE` (embedded), `WORKER_TICK_MS` (1000), `WORKER_LEASE_MS` (30000), `WORKER_SCHEDULE_MAX_LATE_SEC` (300), `WORKER_PENDING_MAX_AGE_SEC` (300).

## Limits
- SQLite: workers must share the same database file on the same host (WAL + `busy_timeout`). For several hosts set `DATABASE_URL=postgres://...`: the lease, compare-and-set and the schedule transaction use the same SQL there (tested: `npm run test:worker:pg`).
- The API rate limiter and login lockout are stored in the database (`rate_hits`, `login_failures`), so they are shared by every process on the same database (`npm run test:crossproc`, `test:crossproc:pg`).
- Next 16: `src/instrumentation.ts` is stable (no experimental flag). At boot, in every `WORKER_MODE`, it runs the production safety checks and opens the database; unsafe configuration (demo seeding on, default/short `SESSION_SECRET`, demo passwords still in the database, unreachable database) makes `next start` print `Refusing to start in production: ...` and **exit with code 1** (tested in `test:e2e`). `npm run worker` opens the database before its loop and exits with code 1 in the same cases (tested in `test:health`).
- Tested with a fake engine (`npm run test:worker`) and a real `next start`. Not tested against a running AzuraCast.

## NOT VERIFIED (session 29)
Docker, AzuraCast, Liquidsoap routing, Piper, Supabase, a CDN, a real PA or venue, and image optimisation against a real public AzuraCast host. The 15 December 2026 Next.js security patch was not yet published.
