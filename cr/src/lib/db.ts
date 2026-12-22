import fs from "fs";
import path from "path";
import { config } from "./config";
import { seedDemoData } from "./seed";

export type SqlValue = string | number | bigint | null;
export interface RunResult { changes: number }

/**
 * Minimal async SQL layer over two drivers: node:sqlite (SQLite) and `pg` (PostgreSQL).
 * SQL is written once with `?` placeholders; the Postgres driver rewrites them to $1, $2, ...
 * Every operation is async so StorageAdapter looks the same on both.
 */
export interface Db {
  readonly dialect: "sqlite" | "postgres";
  all<T>(sql: string, ...p: SqlValue[]): Promise<T[]>;
  get<T>(sql: string, ...p: SqlValue[]): Promise<T | undefined>;
  run(sql: string, ...p: SqlValue[]): Promise<RunResult>;
  /** INSERT that returns the new integer id (Postgres: RETURNING id is appended; SQLite: last_insert_rowid). */
  insert(sql: string, ...p: SqlValue[]): Promise<number>;
  /** Raw SQL, may contain several statements, no parameters (migrations). */
  exec(sql: string): Promise<void>;
  /** Real transaction. `t` must be used for every statement inside it. Nested tx() calls join the outer transaction. */
  tx<T>(fn: (t: Db) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

// ---------- SQLite ----------
interface Stmt {
  all(...p: SqlValue[]): unknown[];
  get(...p: SqlValue[]): unknown;
  run(...p: SqlValue[]): { changes: number | bigint; lastInsertRowid: number | bigint };
}
interface Raw { exec(sql: string): void; prepare(sql: string): Stmt; close(): void }

/** Direct (synchronous underneath) operations on the one SQLite connection. Used for plain statements and inside a transaction. */
class SqliteConn implements Db {
  readonly dialect = "sqlite" as const;
  constructor(protected raw: Raw) {}
  async all<T>(sql: string, ...p: SqlValue[]) { return this.raw.prepare(sql).all(...p) as T[]; }
  async get<T>(sql: string, ...p: SqlValue[]) { return this.raw.prepare(sql).get(...p) as T | undefined; }
  async run(sql: string, ...p: SqlValue[]) { return { changes: Number(this.raw.prepare(sql).run(...p).changes) }; }
  async insert(sql: string, ...p: SqlValue[]) { return Number(this.raw.prepare(sql).run(...p).lastInsertRowid); }
  async exec(sql: string) { this.raw.exec(sql); }
  tx<T>(fn: (t: Db) => Promise<T>): Promise<T> { return fn(this); }
  async close() { /* owned by SqliteDb */ }
}

/**
 * The shared SQLite connection. node:sqlite is synchronous, so a transaction that awaits (it must, to be async)
 * could otherwise have unrelated statements from other requests interleaved into it. While a transaction is open,
 * every other operation on this connection waits for it. Other PROCESSES are handled by SQLite itself
 * (BEGIN IMMEDIATE + busy_timeout).
 */
class SqliteDb extends SqliteConn {
  private busy: Promise<void> | null = null;
  // NOTE: the wait loop and the statement run in the same synchronous stretch (no await between them), so nothing can slip in between.
  async all<T>(sql: string, ...p: SqlValue[]) { while (this.busy) await this.busy; return super.all<T>(sql, ...p); }
  async get<T>(sql: string, ...p: SqlValue[]) { while (this.busy) await this.busy; return super.get<T>(sql, ...p); }
  async run(sql: string, ...p: SqlValue[]) { while (this.busy) await this.busy; return super.run(sql, ...p); }
  async insert(sql: string, ...p: SqlValue[]) { while (this.busy) await this.busy; return super.insert(sql, ...p); }
  async exec(sql: string) { while (this.busy) await this.busy; return super.exec(sql); }
  async tx<T>(fn: (t: Db) => Promise<T>): Promise<T> {
    while (this.busy) await this.busy;
    let release!: () => void;
    this.busy = new Promise<void>((r) => (release = r));
    try {
      this.raw.exec("BEGIN IMMEDIATE");
      try { const r = await fn(new SqliteConn(this.raw)); this.raw.exec("COMMIT"); return r; }
      catch (e) { try { this.raw.exec("ROLLBACK"); } catch { /* already rolled back */ } throw e; }
    } finally { this.busy = null; release(); }
  }
  async close() { this.raw.close(); }
}

// ---------- PostgreSQL ----------
interface PgQueryable { query(text: string, values?: unknown[]): Promise<{ rows: any[]; rowCount: number | null }> }

/** `?` -> `$1, $2, ...`. No SQL in this app contains a literal question mark. */
export function toPgPlaceholders(sql: string) { let i = 0; return sql.replace(/\?/g, () => `$${++i}`); }
const pgVals = (p: SqlValue[]) => p.map((v) => (typeof v === "bigint" ? v.toString() : v));

class PgConn implements Db {
  readonly dialect = "postgres" as const;
  constructor(protected q: PgQueryable) {}
  async all<T>(sql: string, ...p: SqlValue[]) { return (await this.q.query(toPgPlaceholders(sql), pgVals(p))).rows as T[]; }
  async get<T>(sql: string, ...p: SqlValue[]) { return (await this.q.query(toPgPlaceholders(sql), pgVals(p))).rows[0] as T | undefined; }
  async run(sql: string, ...p: SqlValue[]) { return { changes: (await this.q.query(toPgPlaceholders(sql), pgVals(p))).rowCount ?? 0 }; }
  async insert(sql: string, ...p: SqlValue[]) { return Number((await this.q.query(toPgPlaceholders(sql) + " RETURNING id", pgVals(p))).rows[0].id); }
  async exec(sql: string) { await this.q.query(sql); }
  tx<T>(fn: (t: Db) => Promise<T>): Promise<T> { return fn(this); }
  async close() { /* owned by PgDb */ }
}
interface PgPool extends PgQueryable { connect(): Promise<PgQueryable & { release(): void }>; end(): Promise<void> }
class PgDb extends PgConn {
  constructor(private pool: PgPool) { super(pool); }
  async tx<T>(fn: (t: Db) => Promise<T>): Promise<T> {
    const c = await this.pool.connect();
    try {
      await c.query("BEGIN");
      const r = await fn(new PgConn(c));
      await c.query("COMMIT");
      return r;
    } catch (e) { try { await c.query("ROLLBACK"); } catch { /* connection already broken */ } throw e; }
    finally { c.release(); }
  }
  async close() { await this.pool.end(); }
}

async function openPostgres(): Promise<Db> {
  const pg: any = await import("pg");
  const mod = pg.default ?? pg;
  // BIGINT/BIGSERIAL come back as strings by default. Every integer in this schema is far below 2^53.
  mod.types.setTypeParser(20, (v: string) => Number(v));
  const pool: PgPool = new mod.Pool({ connectionString: config.databaseUrl, max: Number(process.env.DATABASE_POOL_MAX) || 10, connectionTimeoutMillis: 10_000 });
  // An idle client dropped by the server must not crash the process.
  (pool as any).on("error", (e: Error) => console.error("[db] idle postgres client error:", e.message));
  await pool.query("SELECT 1");
  return new PgDb(pool);
}

async function openSqlite(): Promise<Db> {
  fs.mkdirSync(path.dirname(config.databaseFile), { recursive: true });
  // process.getBuiltinModule avoids bundler issues with the newer "node:sqlite" builtin.
  const sqlite = (process as unknown as { getBuiltinModule?: (id: string) => any }).getBuiltinModule?.("node:sqlite");
  if (!sqlite) throw new Error("Node.js 22.13 or newer is required (built-in node:sqlite).");
  const raw: Raw = new sqlite.DatabaseSync(config.databaseFile);
  // busy_timeout FIRST: switching a fresh file to WAL takes a lock, and several processes can open a new database at the same moment.
  raw.exec("PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
  for (let i = 0; ; i++) {
    try { raw.exec("PRAGMA journal_mode = WAL;"); break; }
    catch (e) { if (i >= 20 || !/locked|busy/i.test(String((e as Error).message))) throw e; await new Promise((r) => setTimeout(r, 25 + Math.random() * 50)); }
  }
  return new SqliteDb(raw);
}

// ---------- migrations + seed ----------
/** Arbitrary constant: the Postgres advisory lock that serializes migrations/seeding across app and worker processes. */
const MIGRATE_LOCK = 727274;

export async function migrate(db: Db, dir = path.join(process.cwd(), "migrations", db.dialect)) {
  // One transaction for the whole run. Postgres: an advisory lock makes a second process wait, then see everything applied.
  // SQLite: BEGIN IMMEDIATE does the same. DDL is transactional in both, so a failed migration leaves nothing half-applied.
  await db.tx(async (t) => {
    if (t.dialect === "postgres") await t.exec(`SELECT pg_advisory_xact_lock(${MIGRATE_LOCK})`);
    await t.exec("CREATE TABLE IF NOT EXISTS schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL)");
    const done = new Set((await t.all<{ version: string }>("SELECT version FROM schema_migrations")).map((r) => r.version));
    for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
      if (done.has(file)) continue;
      await t.exec(fs.readFileSync(path.join(dir, file), "utf8"));
      await t.run("INSERT INTO schema_migrations (version, applied_at) VALUES (?, ?)", file, new Date().toISOString());
    }
  });
}

const g = globalThis as unknown as { __crDb?: Promise<Db> };

export function getDb(): Promise<Db> {
  return (g.__crDb ??= (async () => {
    const { assertProductionConfig } = await import("./startup");
    assertProductionConfig();
    fs.mkdirSync(config.audioDir, { recursive: true });
    fs.mkdirSync(config.tmpDir, { recursive: true });
    const db = config.dbKind === "postgres" ? await openPostgres() : await openSqlite();
    await migrate(db);
    const { assertNoDemoCredentials } = await import("./startup");
    if (config.seedDemo) {
      await db.tx(async (t) => {
        if (t.dialect === "postgres") await t.exec(`SELECT pg_advisory_xact_lock(${MIGRATE_LOCK})`);
        if ((await t.get<{ n: number }>("SELECT COUNT(*) AS n FROM users"))!.n === 0) await seedDemoData(t);
      });
    }
    await assertNoDemoCredentials(db);
    return db;
  })().catch((e) => { delete g.__crDb; throw e; }));
}

/** Closes the connection (tests, graceful shutdown). The next getDb() reopens it. */
export async function closeDb() {
  const p = g.__crDb; delete g.__crDb;
  if (p) await (await p).close();
}
