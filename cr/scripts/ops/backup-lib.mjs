// Shared helpers for scripts/ops/backup.mjs and restore.mjs. Plain ESM, no TypeScript, no app imports:
// the same drivers as the app (built-in node:sqlite, `pg`) and the same environment rules as src/lib/config.ts.
import { spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";

export const EXIT = { OK: 0, FAILED: 1, USAGE: 2 };
export class UsageError extends Error {}
export class Failure extends Error {}

// mkdir -p that creates one component at a time. fs.mkdirSync(p, {recursive:true}) never returned for a path under
// /proc on Node 22.23 (found in session 34: the scheduled backup hung instead of alerting). This fails fast instead.
export function mkdirp(target) {
  const full = path.resolve(target);
  const missing = [];
  let cur = full;
  for (let i = 0; i < 64; i++) {
    let st = null;
    try { st = fs.statSync(cur); } catch (e) { if (e.code !== "ENOENT") throw e; }
    if (st) { if (!st.isDirectory()) { const e = new Error(`${cur} exists and is not a directory`); e.code = "ENOTDIR"; throw e; } break; }
    missing.push(cur);
    const up = path.dirname(cur);
    if (up === cur) break;
    cur = up;
  }
  if (missing.length >= 64) { const e = new Error(`${full} is nested too deeply`); e.code = "ENAMETOOLONG"; throw e; }
  for (const d of missing.reverse()) { try { fs.mkdirSync(d); } catch (e) { if (e.code !== "EEXIST") throw e; } }
}

export const FORMAT_VERSION = 1;
export const DB_FILES = { sqlite: "database.sqlite", postgres: "database.dump" };
export const AUDIO_ARCHIVE = "audio.tgz";
export const IMAGES_ARCHIVE = "images.tgz"; // added with migration 012; backups made before it have no such file
export const MANIFEST = "manifest.json";
export const SUMS = "SHA256SUMS";

export const maskUrl = (u) => String(u).replace(/\/\/[^@/]*@/, "//***@");
export const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");

/** `--key value` and `--flag` parser. `spec` = { key: "value" | "flag" }. Throws UsageError on anything unknown. */
export function parseArgs(argv, spec) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const kind = spec[a.slice(2)];
    if (!kind) throw new UsageError(`unknown option ${a}`);
    if (kind === "flag") out[a.slice(2)] = true;
    else { const v = argv[++i]; if (v === undefined || v.startsWith("--")) throw new UsageError(`${a} needs a value`); out[a.slice(2)] = v; }
  }
  return out;
}

/** Reads .env / .env.local like Next does (variables already set win), then applies explicit overrides. */
export async function resolveTarget({ databaseUrl, dataDir } = {}) {
  const nextEnv = (await import("@next/env")).default;
  nextEnv.loadEnvConfig(process.cwd(), process.env.NODE_ENV !== "production", { info: () => {}, error: () => {} });
  const dbUrl = (databaseUrl ?? process.env.DATABASE_URL ?? "").trim();
  const dir = path.resolve(dataDir ?? process.env.DATA_DIR ?? "./data");
  const kind = /^postgres(ql)?:\/\//i.test(dbUrl) ? "postgres" : dbUrl === "" || dbUrl.startsWith("file:") ? "sqlite" : null;
  if (!kind) throw new UsageError(`DATABASE_URL must start with file: (SQLite) or postgres:// (PostgreSQL); got '${dbUrl.split(":")[0]}:...'`);
  return {
    kind, dbUrl, dataDir: dir, audioDir: path.join(dir, "audio"), imagesDir: path.join(dir, "images"),
    sqliteFile: kind === "sqlite" ? (dbUrl.startsWith("file:") ? path.resolve(dbUrl.slice(5)) : path.join(dir, "control-room.db")) : null,
  };
}

/** libpq environment for pg_dump / pg_restore: the password never appears on a command line. */
export function pgEnv(dbUrl) {
  const u = new URL(dbUrl);
  const env = { ...process.env };
  env.PGHOST = u.hostname; if (u.port) env.PGPORT = u.port;
  if (u.username) env.PGUSER = decodeURIComponent(u.username);
  if (u.password) env.PGPASSWORD = decodeURIComponent(u.password);
  env.PGDATABASE = decodeURIComponent(u.pathname.replace(/^\//, ""));
  const ssl = u.searchParams.get("sslmode"); if (ssl) env.PGSSLMODE = ssl;
  return env;
}

export function run(cmd, args, { env, input } = {}) {
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { env: env ?? process.env, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"] });
    let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => reject(new Failure(e.code === "ENOENT" ? `'${cmd}' not found on PATH` : `${cmd}: ${e.message}`)));
    p.on("close", (code) => resolve({ code, out, err }));
    if (input !== undefined) p.stdin.end(input);
  });
}

export const sha256File = (file) => new Promise((resolve, reject) => {
  const h = crypto.createHash("sha256");
  fs.createReadStream(file).on("data", (d) => h.update(d)).on("error", reject).on("end", () => resolve(h.digest("hex")));
});

/** Every regular file under `dir`, as { name (relative, "/" separated), size, sha256 }, sorted. Anything else (link, device) is a Failure. */
export async function hashTree(dir, prefix = "", what = "audio") {
  const out = [];
  const walk = async (rel) => {
    for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
      const r = rel ? `${rel}/${e.name}` : e.name;
      const full = path.join(dir, r);
      if (e.isDirectory()) await walk(r);
      else if (e.isFile() && !fs.lstatSync(full).isSymbolicLink()) out.push({ name: prefix + r, size: fs.statSync(full).size, sha256: await sha256File(full) });
      else throw new Failure(`unexpected non-regular file in ${what}: ${prefix}${r}`);
    }
  };
  if (fs.existsSync(dir)) await walk("");
  return out.sort((a, b) => (a.name < b.name ? -1 : 1));
}

// ---------- content fingerprints (same algorithm for both databases) ----------
const normValue = (v) => (v === null || v === undefined ? null : Buffer.isBuffer(v) || v instanceof Uint8Array ? "hex:" + Buffer.from(v).toString("hex") : typeof v === "bigint" ? v.toString() : v);
const qi = (s) => `"${String(s).replace(/"/g, '""')}"`;

function hashRows(cols, rows) {
  const h = crypto.createHash("sha256");
  h.update("cols:" + cols.join(",") + "\n");
  for (const r of rows) h.update(JSON.stringify(cols.map((c) => normValue(r[c]))) + "\n");
  return { rows: rows.length, sha256: h.digest("hex") };
}

/** Per-table { rows, sha256 } for an open node:sqlite DatabaseSync. Rows are read in primary-key order (all columns if there is none). */
export function fingerprintSqlite(raw) {
  const out = {};
  const tables = raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all().map((r) => r.name);
  for (const t of tables) {
    const info = raw.prepare(`PRAGMA table_info(${qi(t)})`).all();
    const cols = info.map((c) => c.name);
    const pk = info.filter((c) => c.pk > 0).sort((a, b) => a.pk - b.pk).map((c) => c.name);
    const order = (pk.length ? pk : cols).map(qi).join(", ");
    out[t] = hashRows(cols, raw.prepare(`SELECT ${cols.map(qi).join(", ")} FROM ${qi(t)} ORDER BY ${order}`).all());
  }
  return out;
}

/** Same for a connected `pg` client (ideally inside one REPEATABLE READ transaction). */
export async function fingerprintPg(client) {
  const out = {};
  const tables = (await client.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name")).rows.map((r) => r.table_name);
  for (const t of tables) {
    const cols = (await client.query("SELECT column_name FROM information_schema.columns WHERE table_schema='public' AND table_name=$1 ORDER BY ordinal_position", [t])).rows.map((r) => r.column_name);
    const pk = (await client.query(
      `SELECT a.attname FROM pg_index i JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = ANY(i.indkey)
       WHERE i.indrelid = $1::regclass AND i.indisprimary ORDER BY array_position(i.indkey::int2[], a.attnum)`, [`public.${qi(t)}`])).rows.map((r) => r.attname);
    const order = (pk.length ? pk : cols).map(qi).join(", ");
    out[t] = hashRows(cols, (await client.query(`SELECT ${cols.map(qi).join(", ")} FROM public.${qi(t)} ORDER BY ${order}`)).rows);
  }
  return out;
}

export async function pgClient(url) {
  const pg = await import("pg");
  const mod = pg.default ?? pg;
  mod.types.setTypeParser(20, (v) => Number(v)); // BIGINT as number, exactly like the app (db.ts)
  const c = new mod.Client({ connectionString: url, connectionTimeoutMillis: 10_000 });
  await c.connect();
  return c;
}

export function openSqlite(file, { readOnly = false } = {}) {
  const sqlite = process.getBuiltinModule?.("node:sqlite");
  if (!sqlite) throw new Failure("Node.js 22.13 or newer is required (built-in node:sqlite).");
  const raw = new sqlite.DatabaseSync(file, readOnly ? { readOnly: true } : {});
  raw.exec("PRAGMA busy_timeout = 5000;");
  return raw;
}

export function diffFingerprints(expected, actual) {
  const problems = [];
  for (const t of Object.keys(expected)) {
    if (!actual[t]) problems.push(`table '${t}' is missing`);
    else if (actual[t].rows !== expected[t].rows) problems.push(`table '${t}': ${actual[t].rows} rows, expected ${expected[t].rows}`);
    else if (actual[t].sha256 !== expected[t].sha256) problems.push(`table '${t}': same row count but different content`);
  }
  for (const t of Object.keys(actual)) if (!expected[t]) problems.push(`unexpected table '${t}'`);
  return problems;
}

// ---------- archive safety ----------
/** Lists the audio archive and refuses anything that could write outside the target or create links/devices. Returns the entry names. */
export async function checkAudioArchive(archive, top = "audio") {
  const names = await run("tar", ["-tzf", archive]);
  const verbose = await run("tar", ["-tvzf", archive]);
  if (names.code !== 0 || verbose.code !== 0) throw new Failure(`${top} archive cannot be read: ${(names.err || verbose.err).trim().split("\n")[0]}`);
  const n = names.out.split("\n").filter(Boolean), v = verbose.out.split("\n").filter(Boolean);
  if (n.length !== v.length) throw new Failure(`${top} archive listing is inconsistent (unusual file names); refusing`);
  n.forEach((name, i) => {
    const clean = name.replace(/^\.\//, "");
    if (/[\u0000-\u001f]/.test(name)) throw new Failure(`${top} archive has a control character in an entry name; refusing`);
    if (clean.startsWith("/") || /(^|\/)\.\.(\/|$)/.test(clean)) throw new Failure(`${top} archive entry escapes the target: ${JSON.stringify(name)}`);
    if (clean !== top && clean !== `${top}/` && !clean.startsWith(`${top}/`)) throw new Failure(`${top} archive entry outside ${top}/: ${JSON.stringify(name)}`);
    if (!["-", "d"].includes(v[i][0])) throw new Failure(`${top} archive entry is a link or special file (type '${v[i][0]}'): ${JSON.stringify(name)}`);
  });
  return n;
}

/** Announcement rows whose audio file is not in `fileNames` (a Set of bare file names). */
export function rowsWithoutAudio(rows, fileNames) {
  return rows.filter((r) => !fileNames.has(r.filename)).map((r) => ({ id: Number(r.id), filename: r.filename }));
}

export function writeSums(dir, names) {
  return Promise.all(names.map(async (n) => `${await sha256File(path.join(dir, n))}  ${n}`)).then((lines) => {
    fs.writeFileSync(path.join(dir, SUMS), lines.join("\n") + "\n", { mode: 0o600 });
  });
}
