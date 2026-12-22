# Supabase notes (planned, never tried)

Owner answer, session 26: Supabase is **planned**. Nothing here was run against Supabase. This page lists what the code does, so whoever connects it knows what to check. It is not a guide that was tested.

## What the code does today
- `DATABASE_URL=postgres://...` selects PostgreSQL (`src/lib/db.ts`). The driver is `pg` (`Pool`, max `DATABASE_POOL_MAX`, default 10; connection timeout 10 s). Only `connectionString` is passed: any TLS setting must be in the URL (for example `?sslmode=require`) as `pg` reads it. No custom CA option exists.
- Migrations (`migrations/postgres`) and seeding run inside one transaction guarded by `pg_advisory_xact_lock`, so the app and the worker can start together.
- Authentication is the app's own username/password plus a signed cookie. Supabase Auth is **not** used and `AuthenticationAdapter` was not changed. No Row Level Security policies exist; the app is the only client and uses one database role.
- The backup script (`scripts/ops/backup.mjs`) uses `pg_dump`/`pg_restore`, which need a direct connection to the database, not a transaction pooler.

## To check before relying on it (all UNTESTED)
1. Which Supabase connection string to use: direct, session pooler or transaction pooler. The app, the worker and the migration step each hold connections; add up `DATABASE_POOL_MAX` across processes against the plan's connection limit.
2. Whether the advisory lock and the migration transaction behave behind the chosen pooler.
3. TLS: whether `sslmode=require` is enough or the project's CA is needed (would need a small code change; not made).
4. The database role: the migrations create tables, so the role needs that right. Tables created through the app are not shielded by Supabase's auto-exposed API unless the Data API is enabled; decide whether to disable it for these tables, since RLS is not configured.
5. Run `npm run test:parity` and the PostgreSQL suites with `DATABASE_URL` pointing at a throwaway Supabase project (not production) and record the result.
6. Backups: run the backup script with a direct URL, and compare with the provider's own backups.
7. Files (uploaded audio) stay on the app's disk (`DATA_DIR/audio`); Supabase Storage is not used.

## Session 27 status
Still **not tried**. The task list asked the owner to paste a connection string in the first message of the session; none arrived, so nothing was run against Supabase and no host was contacted. Before it can be tried: (a) the project must be an EMPTY throwaway one (parity and the PostgreSQL suites create tables and seed demo data); (b) the string given in session 26 had raw `%`, `#`, `@`, `;`, `[`, `]` in the password and would not parse as a URL: percent-encode them, or change the password to letters and digits; (c) the direct host `db.<ref>.supabase.co:5432` may be IPv6-only and unreachable from the test sandbox or blocked by its allowlist; then the session-pooler string is the one to try (not the transaction pooler for `pg_dump`, see above); (d) the password shown in chat should be rotated. The string is used only as the `DATABASE_URL` environment variable for test commands and is never written to a file.

## Session 28 status
Still **not tried**. The owner pasted a direct-host string (`db.<ref>.supabase.co:5432`) in chat. The host name did not resolve from the test sandbox, so no connection was made and nothing was run. Next attempt needs the **Session pooler** string from the Supabase dashboard (Connect), plus network access to that host. Reset the database password first, since it has been pasted in chat.

## Session 36: PostgreSQL suites behind a local PgBouncer (NOT Supabase)
Local only: PgBouncer 1.22.0 (apt) on 127.0.0.1:6432 in front of local PostgreSQL 16, wildcard database entry (`* = host=127.0.0.1 port=5432`), `auth_type = scram-sha-256` with a userlist, `default_pool_size 20`, `max_client_conn 200`. Files and runner: `scripts/session36-tools/pgbouncer/`. `CR_TEST_PG_URL` pointed at port 6432, so each suite created its own database, ran, and dropped it through the pooler (the PgBouncer log showed about 295 logins for the first mode, for `postgres` and the `cr_test_*` databases). The application and worker connect with `pg.Pool` (default max 10), `connectionString` only.

| suite | session mode | transaction mode |
|---|---|---|
| `test:parity` (10 migrations, 19 tables) | exit 0 | exit 0 |
| `test:smoke:pg` | 20 passed | 20 passed |
| `test:backend:pg` | 16 passed | 16 passed |
| `test:worker:pg` | 24 passed | 24 passed |
| `test:website:pg` | 98 passed | 98 passed |
| `test:library:pg` | 131 passed, 0 failed | 131 passed, 0 failed |
| `test:random:pg` | 54 passed | 54 passed |
| `test:health:pg` | 8 passed | 8 passed |
| `test:admin:pg` | 22 passed | 22 passed |
| `test:crossproc:pg` | 16 passed | 16 passed |
| `test:piper:pg` | SKIPPED (exit 2: no Piper binary or voices in the sandbox) | SKIPPED (same) |

Every run was exit 0 except the skipped Piper suite. No failure appeared in transaction mode, which fits the code: migrations and seeding use `pg_advisory_xact_lock` (transaction-scoped) and no named prepared statements or session-level `SET`/advisory locks were hit by these suites. What this does NOT show: a long soak under load, many app processes sharing a small pool (`default_pool_size 20` against up to 10 connections per process, three or more processes), `test:security:pg`, `test:e2e:pg`, `test:fuzz:pg`, `test:csp:pg`, `test:dbcheck:pg`, the backup/restore suites (`pg_dump`/`pg_restore` need a direct connection, not a transaction pooler, and were not pointed at the pooler), a real Supabase pooler (different PgBouncer/Supavisor version, TLS, per-plan limits, IPv6-only hosts) or any Supabase feature. An earlier run of the same list in session mode (from files left in `/tmp/pgb`, not started by me in this conversation) gave identical counts and was discarded in favour of the re-run above.

## NOT VERIFIED
Everything above. No Supabase project, pooler, TLS setting, role, Data API setting or backup was tried. Plain local PostgreSQL 16 is the only PostgreSQL the tests have used.

NOT VERIFIED
