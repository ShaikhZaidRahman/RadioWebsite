# Random announcements

Automatic, occasional announcements (station IDs, campus notices) chosen from clips an administrator has approved for it. **Off by default.** Tested only against the simulated backend and standalone engine code; nothing here has run on AzuraCast, and in SIMULATED mode nothing is broadcast.

## Who can do what
| Action | Admin | Operator | RJ |
|---|---|---|---|
| See the page and settings (`random:view`) | yes | yes | no |
| Pause / resume (`random:pause`) | yes | yes | no |
| Change rules, categories, tick clips (`random:manage`) | yes | no | no |

## Rules (evaluated in order; the first "no" wins, nothing is queued)
1. Feature enabled, then not paused. Enabling or resuming starts a fresh random countdown, so nothing fires the instant it is switched on.
2. Due: next trigger time reached (random between the min and max gap).
3. Allowed hours in the configured IANA time zone (default `Asia/Kolkata` since migration 009; an administrator can change it; databases where an administrator already saved settings keep what they saved). Overnight windows such as 22:00-06:00 work; start is inclusive, end exclusive.
4. Minimum gap since the last automatic trigger.
5. No live RJ on air, unless an administrator allows it. If the live status cannot be read on a real backend the trigger is blocked (fail closed). In simulated mode there is no station to ask, so it counts as "not live".
6. The announcement queue must be empty (nothing pending or playing).
7. An eligible clip: active, ticked for random play, in an enabled category, and not the clip played last.

A blocked slot stays due and is retried every worker tick; the reason is audited once per reason (`random_skip`).

## What an automatic trigger is
Normal priority, never forced. Destination is the single destination the clip's category is restricted to (default `WEB_ONLY`). The queue item and one audit line (`random_trigger`, listing the rules that passed) are written in one transaction, and the slot is claimed with a compare-and-set, so two workers or two overlapping evaluations produce exactly one item. Pausing or disabling between the check and the claim still stops it.

## Setup
Admin: **Random** page > set time zone, hours, gap, live-RJ rule > enable categories (with their destination) > tick clips > enable. The worker leader runs the check after each queue pass (`WORKER_MODE=embedded` or `npm run worker`).

## Tests
`npm run test:random` / `test:random:pg` (54 checks: one per safeguard, races, validation, worker integration) and the API checks in `test:e2e`. `scripts/session15-tools/run-random-mutations.sh` switches each tagged safeguard in `src/lib/random.ts` off in turn and expects the test to fail (all nine were detected in session 16).

## Quiet dates, event days and expiry (session 35)
Administrators can mark dates on which nothing is triggered automatically (quiet dates) and dates on which only listed clips may be chosen (event days), and clips can carry a last day after which they are never chosen. Dates use the time zone above. Details: `docs/LIBRARY_TOOLS.md`. Tests: `npm run test:library` (and `:pg`).

NOT VERIFIED
