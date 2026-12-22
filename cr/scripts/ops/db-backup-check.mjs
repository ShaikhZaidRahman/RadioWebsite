#!/usr/bin/env node
// Database + backup check: is the database reachable, and is the NEWEST backup recent, intact and not empty? One-shot, for cron / a systemd timer.
// Usage: node scripts/ops/db-backup-check.mjs --backup-dir <dir> [--max-age-hours 26] [--core-tables users,schema_migrations]
//          [--data-dir <dir>] [--database-url <url>] [--skip-db] [--webhook <url>] [--webhook-on-ok] [--json]
//   --backup-dir     folder that holds the cr-backup-<UTC time>/ directories written by scripts/ops/backup.mjs (required)
//   --max-age-hours  the newest backup must have been created less than this long ago (default 26: a daily backup plus a little slack)
//   --core-tables    tables that must have at least one row in the backup's manifest (default users,schema_migrations)
//   --skip-db        only check the backup (for a monitoring host that cannot reach the database)
//   --data-dir / --database-url  same meaning and defaults as backup.mjs (DATA_DIR / DATABASE_URL from the environment or .env)
// Checks: (1) database reachable: SQLite opens read-only and PRAGMA quick_check says ok; PostgreSQL answers SELECT 1 within 10 s.
//   (2) a backup directory exists, (3) its manifest.json is valid and its created_at is not older than --max-age-hours (and not in the future),
//   (4) SHA256SUMS lists the database file, audio.tgz and manifest.json and every checksum matches, (5) the core tables are not empty in the manifest.
// Exit codes: 0 OK | 1 a check failed (database down, no backup, stale, corrupt, empty) | 2 usage error | 3 the check itself could not run (unexpected error)
// It does NOT restore anything and does NOT prove a backup restores on another machine (restore.mjs, run by hand, does that). It does not look
// for an off-server copy. It holds no state: every failing run alerts again. Webhook: same payload style and rules as stream-monitor.mjs
// (POST JSON on every non-OK result, also on OK with --webhook-on-ok; URL may come from CR_MONITOR_WEBHOOK; a failed webhook never changes the exit code).
// Secrets: URLs are printed masked (//***@host); the database password is never printed.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { DB_FILES, AUDIO_ARCHIVE, FORMAT_VERSION, MANIFEST, SUMS, UsageError, maskUrl, openSqlite, parseArgs, pgClient, resolveTarget, sha256File } from "./backup-lib.mjs";
import { sendWebhook } from "./stream-monitor.mjs";

export const EXIT = { OK: 0, FAILED: 1, USAGE: 2, COULD_NOT_RUN: 3 };
const DIR_RE = /^cr-backup-(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/;
const USAGE = "usage: node scripts/ops/db-backup-check.mjs --backup-dir DIR [--max-age-hours 26] [--core-tables a,b] [--data-dir DIR] [--database-url URL] [--skip-db] [--webhook URL] [--webhook-on-ok] [--json]";
const originOnly = (u) => { try { return new URL(u).origin; } catch { return "(invalid url)"; } };
const withTimeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(`${what} did not answer within ${ms / 1000}s`)), ms))]);

/** (1) Database reachable. Returns { ok, detail }. Never throws for an ordinary failure. */
export async function checkDatabase({ databaseUrl, dataDir } = {}) {
  let t;
  try { t = await resolveTarget({ databaseUrl, dataDir }); } catch (e) { if (e instanceof UsageError) throw e; return { ok: false, detail: maskUrl(e.message) }; }
  try {
    if (t.kind === "sqlite") {
      if (!fs.existsSync(t.sqliteFile)) return { ok: false, detail: `SQLite database not found: ${t.sqliteFile}` };
      const raw = openSqlite(t.sqliteFile, { readOnly: true });
      try {
        const qc = raw.prepare("PRAGMA quick_check").all();
        if (qc.length !== 1 || qc[0].quick_check !== "ok") return { ok: false, detail: `SQLite quick_check failed: ${JSON.stringify(qc).slice(0, 200)}` };
      } finally { raw.close(); }
      return { ok: true, detail: `SQLite opens read-only, quick_check ok (${path.basename(t.sqliteFile)})` };
    }
    const c = await withTimeout(pgClient(t.dbUrl), 12_000, "PostgreSQL connection");
    try {
      const r = await withTimeout(c.query("SELECT 1 AS ok"), 10_000, "PostgreSQL SELECT 1");
      if (r.rows[0]?.ok !== 1) return { ok: false, detail: "PostgreSQL answered, but not with the expected result" };
    } finally { await c.end().catch(() => {}); }
    return { ok: true, detail: "PostgreSQL answers SELECT 1" };
  } catch (e) {
    return { ok: false, detail: `database not reachable: ${maskUrl(String(e.message)).split("\n")[0].slice(0, 200)}` };
  }
}

/** Parses SHA256SUMS ("<64 hex>  <name>" per line). Returns Map name -> hash, or throws a plain Error on a malformed line or an unsafe name. */
function parseSums(text) {
  const m = new Map();
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const x = /^([0-9a-f]{64}) {2}(.+)$/.exec(line);
    if (!x) throw new Error(`${SUMS} has a malformed line`);
    if (x[2].includes("/") || x[2].includes("\\") || x[2] === ".." || x[2] === ".") throw new Error(`${SUMS} lists an unsafe name`);
    m.set(x[2], x[1]);
  }
  return m;
}

/** (2)-(5) Checks the newest backup directory under `backupDir`. Returns { checks: [{name, ok, detail}], newest, ageHours, warnings }. */
export async function checkBackups(backupDir, { maxAgeHours = 26, coreTables = ["users", "schema_migrations"], now = Date.now() } = {}) {
  const checks = []; const warnings = [];
  const add = (name, ok, detail) => { checks.push({ name, ok, detail }); return ok; };
  let entries;
  try { entries = fs.readdirSync(backupDir, { withFileTypes: true }); }
  catch (e) { add("backup folder", false, `cannot read ${backupDir}: ${e.code || e.message}`); return { checks, newest: null, ageHours: null, warnings }; }
  const dirs = entries.filter((e) => e.isDirectory() && DIR_RE.test(e.name)).map((e) => e.name).sort(); // the UTC stamp sorts like time
  if (!dirs.length) { add("backup present", false, `no cr-backup-<UTC time> directory in ${backupDir}`); return { checks, newest: null, ageHours: null, warnings }; }
  const newest = dirs[dirs.length - 1];
  const dir = path.join(backupDir, newest);
  add("backup present", true, `${dirs.length} backup(s); newest is ${newest}`);

  // manifest
  let manifest;
  try {
    manifest = JSON.parse(fs.readFileSync(path.join(dir, MANIFEST), "utf8"));
    if (manifest?.format !== FORMAT_VERSION) throw new Error(`manifest format ${JSON.stringify(manifest?.format)}, expected ${FORMAT_VERSION}`);
    if (!manifest.tables || typeof manifest.tables !== "object" || !manifest.db?.file) throw new Error("manifest has no tables or database entry");
    if (manifest.db.file !== DB_FILES[manifest.db.kind]) throw new Error(`manifest names an unexpected database file ${JSON.stringify(manifest.db.file)}`);
    add("manifest", true, `${MANIFEST} valid (${manifest.db.kind}, ${Object.keys(manifest.tables).length} tables)`);
  } catch (e) { add("manifest", false, `${MANIFEST} missing or invalid: ${e.code === "ENOENT" ? "file not found" : e.message}`); manifest = null; }

  // freshness
  let ageHours = null;
  const created = manifest ? Date.parse(manifest.created_at) : NaN;
  if (manifest && Number.isNaN(created)) add("freshness", false, "manifest.created_at is missing or not a date");
  else if (manifest) {
    ageHours = (now - created) / 3_600_000;
    if (ageHours < -0.1) add("freshness", false, `backup claims to be from the future (${(-ageHours).toFixed(1)} h ahead): clock problem?`);
    else if (ageHours >= maxAgeHours) add("freshness", false, `newest backup is ${ageHours.toFixed(1)} h old (limit ${maxAgeHours} h)`);
    else add("freshness", true, `newest backup is ${Math.max(0, ageHours).toFixed(1)} h old (limit ${maxAgeHours} h)`);
  }

  // checksums
  try {
    const sums = parseSums(fs.readFileSync(path.join(dir, SUMS), "utf8"));
    const needed = [manifest?.db?.file ?? DB_FILES.sqlite, AUDIO_ARCHIVE, MANIFEST];
    const problems = [];
    if (!manifest) needed.splice(0, 1); // unknown database file name: still check what we can
    for (const n of needed) if (!sums.has(n)) problems.push(`${n} not listed in ${SUMS}`);
    for (const [n, h] of sums) {
      const f = path.join(dir, n);
      if (!fs.existsSync(f)) { problems.push(`${n} is missing`); continue; }
      if ((await sha256File(f)) !== h) problems.push(`${n} does not match its checksum`);
    }
    if (problems.length) add("checksums", false, problems.slice(0, 5).join("; "));
    else add("checksums", true, `${sums.size} file(s) match ${SUMS}`);
  } catch (e) { add("checksums", false, e.code === "ENOENT" ? `${SUMS} missing` : e.message); }

  // core tables
  if (manifest) {
    const empty = coreTables.filter((t) => !(manifest.tables[t]?.rows > 0));
    if (empty.length) add("core tables", false, `empty or missing in the backup: ${empty.join(", ")}`);
    else add("core tables", true, `not empty: ${coreTables.map((t) => `${t}=${manifest.tables[t].rows}`).join(", ")}`);
    const miss = manifest.consistency?.rows_without_audio_count;
    if (miss > 0) warnings.push(`${miss} announcement row(s) point at audio that is not in this backup`);
  }
  return { checks, newest, ageHours, warnings };
}

export async function runCheck(opts) {
  const results = [];
  if (!opts.skipDb) { const d = await checkDatabase({ databaseUrl: opts.databaseUrl, dataDir: opts.dataDir }); results.push({ name: "database", ok: d.ok, detail: d.detail }); }
  const b = await checkBackups(opts.backupDir, { maxAgeHours: opts.maxAgeHours, coreTables: opts.coreTables });
  results.push(...b.checks);
  const failed = results.filter((r) => !r.ok);
  return { status: failed.length ? "FAILED" : "OK", exit: failed.length ? EXIT.FAILED : EXIT.OK, results, newest: b.newest, ageHours: b.ageHours, warnings: b.warnings };
}

async function main() {
  const usage = (m) => { console.error(`db-backup-check: ${m}\n${USAGE}`); process.exit(EXIT.USAGE); };
  let a;
  try { a = parseArgs(process.argv.slice(2), { "backup-dir": "value", "max-age-hours": "value", "core-tables": "value", "data-dir": "value", "database-url": "value", "skip-db": "flag", webhook: "value", "webhook-on-ok": "flag", json: "flag", help: "flag" }); }
  catch (e) { return usage(e.message); }
  if (a.help) { console.log(USAGE); process.exit(0); }
  if (a._.length) usage("unexpected argument");
  if (!a["backup-dir"]) usage("--backup-dir is required");
  const maxAgeHours = Number(a["max-age-hours"] ?? "26");
  if (!(maxAgeHours > 0 && maxAgeHours <= 24 * 366)) usage("--max-age-hours must be a number above 0 and at most 8784");
  const coreTables = (a["core-tables"] ?? "users,schema_migrations").split(",").map((s) => s.trim()).filter(Boolean);
  if (!coreTables.length || coreTables.some((t) => !/^[A-Za-z_][A-Za-z0-9_]*$/.test(t))) usage("--core-tables must be a comma-separated list of table names");
  const hook = (a.webhook || process.env.CR_MONITOR_WEBHOOK || "").trim();
  if (hook && !/^https?:\/\//i.test(hook)) usage("the webhook must be an http(s) URL");

  let res;
  try { res = await runCheck({ backupDir: path.resolve(a["backup-dir"]), maxAgeHours, coreTables, skipDb: !!a["skip-db"], databaseUrl: a["database-url"], dataDir: a["data-dir"] }); }
  catch (e) {
    if (e instanceof UsageError) return usage(e.message);
    console.error(`db-backup-check COULD NOT RUN: ${maskUrl(String(e.message))}`); process.exit(EXIT.COULD_NOT_RUN);
  }
  const checked_at = new Date().toISOString();
  const summary = res.results.filter((r) => !r.ok).map((r) => `${r.name}: ${r.detail}`).join(" | ") || "all checks passed";
  if (a.json) console.log(JSON.stringify({ status: res.status, exit_code: res.exit, newest_backup: res.newest, age_hours: res.ageHours === null ? null : Math.round(res.ageHours * 10) / 10, checks: res.results, warnings: res.warnings, checked_at }));
  else {
    console.log(`${checked_at} ${res.status}`);
    for (const r of res.results) console.log(`  ${r.ok ? "ok  " : "FAIL"} ${r.name}: ${r.detail}`);
    for (const w of res.warnings) console.log(`  warn ${w}`);
  }
  if (hook && (res.exit !== EXIT.OK || a["webhook-on-ok"])) {
    const w = await sendWebhook(hook, { status: res.status, exit_code: res.exit, text: `DB/backup check ${res.status}: ${summary}`, detail: summary, checks: res.results, warnings: res.warnings, newest_backup: res.newest, checked_at, host: os.hostname() });
    if (!w.ok) console.error(`WEBHOOK FAILED (${originOnly(hook)}): ${maskUrl(String(w.detail))}. The check's exit code is unchanged.`);
  }
  process.exit(res.exit);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main();
