#!/usr/bin/env node
// Tests scripts/ops/db-backup-check.mjs with REAL backups made by scripts/ops/backup.mjs from a database created by the real app code
// (scripts/backup-test-app.ts), then damaged on purpose. CR_TEST_DB=sqlite (default) | postgres (CR_TEST_PG_URL admin connection, default
// postgres://cr:crtest@127.0.0.1:5432/postgres; needs pg_dump). Run: npm run test:dbcheck / test:dbcheck:pg
// Not a real server, not a real backup store, not off-site copies. Everything runs against temp directories and throwaway databases.
import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, summary, startHook, run } from "./ops-testkit.mjs";
import { SUMS, pgClient, writeSums } from "./ops/backup-lib.mjs";

const KIND = process.env.CR_TEST_DB || "sqlite";
const ADMIN = process.env.CR_TEST_PG_URL || "postgres://cr:crtest@127.0.0.1:5432/postgres";
const ROOT = path.resolve(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-dbchk-"));
const pgDbs = [];
const DBFILE = KIND === "sqlite" ? "database.sqlite" : "database.dump";

function target(label) {
  const dataDir = path.join(tmp, label);
  if (KIND === "sqlite") return { dataDir, url: `file:${path.join(dataDir, "control-room.db")}`, file: path.join(dataDir, "control-room.db") };
  const name = `cr_chk_${label}_${crypto.randomBytes(3).toString("hex")}`.toLowerCase();
  const u = new URL(ADMIN); u.pathname = `/${name}`;
  return { dataDir, url: u.toString(), name };
}
async function createDb(t) { if (KIND === "postgres") { const c = await pgClient(ADMIN); await c.query(`CREATE DATABASE ${t.name}`); await c.end(); pgDbs.push(t.name); } }
function seed(t, demo) {
  fs.mkdirSync(t.dataDir, { recursive: true });
  return spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), ["scripts/backup-test-app.ts", "seed"], { cwd: ROOT, encoding: "utf8",
    env: { ...process.env, DATA_DIR: t.dataDir, DATABASE_URL: t.url, SEED_DEMO_DATA: demo ? "true" : "false", NODE_ENV: "development" } });
}
function cli(script, args, env = {}) {
  const r = spawnSync("node", [path.join(ROOT, "scripts/ops", script), ...args], { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } });
  return { code: r.status, out: r.stdout || "", err: r.stderr || "" };
}
const backupTo = (t, out) => { const r = cli("backup.mjs", ["--data-dir", t.dataDir, "--database-url", t.url, "--out", out]); return { ...r, dir: /Backup written: (.+)/.exec(r.out)?.[1]?.trim() }; };
const chk = (backupDir, extra = [], env = {}) => cli("db-backup-check.mjs", ["--backup-dir", backupDir, "--skip-db", ...extra], env);
const chkDb = (t, backupDir, extra = [], env = {}) => cli("db-backup-check.mjs", ["--backup-dir", backupDir, "--data-dir", t.dataDir, "--database-url", t.url, ...extra], env);
const chkA = async (backupDir, extra = [], env = {}) => { const r = await run("node", [path.join(ROOT, "scripts/ops/db-backup-check.mjs"), "--backup-dir", backupDir, "--skip-db", ...extra], { cwd: ROOT, env: { ...process.env, ...env } }); return r; };
const json = (r) => { try { return JSON.parse(r.out); } catch { return {}; } };
const failedNames = (r) => (json(r).checks || []).filter((c) => !c.ok).map((c) => c.name);
const copy = (from, to) => fs.cpSync(from, to, { recursive: true });
const resum = (dir) => { fs.rmSync(path.join(dir, SUMS)); return writeSums(dir, fs.readdirSync(dir).filter((f) => f !== SUMS)); };
const editManifest = async (dir, fn) => { const f = path.join(dir, "manifest.json"); const m = JSON.parse(fs.readFileSync(f, "utf8")); fn(m); fs.writeFileSync(f, JSON.stringify(m, null, 2) + "\n"); await resum(dir); };
const flipByte = (file, at = 100) => { const b = fs.readFileSync(file); b[at % b.length] ^= 0xff; fs.writeFileSync(file, b); };
const stampName = (d) => `cr-backup-${d.toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z")}`;
/** A fresh folder holding one copy of `good`, renamed to the stamp of `date`, so tests can mix old and new directories. */
const folderWith = (good, ...dates) => { const f = fs.mkdtempSync(path.join(tmp, "f-")); for (const d of dates) copy(good, path.join(f, stampName(d))); return f; };

async function main() {
  console.log(`db-backup-check test, database: ${KIND}`);
  const src = target("src"); await createDb(src);
  const sd = seed(src, true);
  check("source created by the app code (migrations + demo seed)", sd.status === 0, sd.stderr.slice(0, 300));
  const good = backupTo(src, path.join(tmp, "backups")).dir;
  check("a real backup was made by backup.mjs", !!good && fs.existsSync(good));
  const now = new Date();

  // ---------- usage errors ----------
  check("no --backup-dir -> exit 2", cli("db-backup-check.mjs", []).code === 2);
  check("unknown option -> exit 2", cli("db-backup-check.mjs", ["--bogus"]).code === 2);
  check("positional argument -> exit 2", cli("db-backup-check.mjs", ["--backup-dir", tmp, "x"]).code === 2);
  check("--max-age-hours 0 -> exit 2", chk(tmp, ["--max-age-hours", "0"]).code === 2);
  check("--max-age-hours abc -> exit 2", chk(tmp, ["--max-age-hours", "abc"]).code === 2);
  check("--core-tables with an SQL fragment -> exit 2", chk(tmp, ["--core-tables", "users;drop"]).code === 2);
  check("webhook with file:// scheme -> exit 2", chk(tmp, ["--webhook", "file:///etc/passwd"]).code === 2);
  check("--help -> exit 0", cli("db-backup-check.mjs", ["--help"]).code === 0);

  // ---------- healthy ----------
  const folderOk = path.join(tmp, "backups");
  let r = chk(folderOk, ["--json"]);
  let j = json(r);
  check("fresh real backup, --skip-db -> exit 0, status OK, every check ok", r.code === 0 && j.status === "OK" && j.checks.length === 5 && j.checks.every((c) => c.ok), r.out + r.err);
  check("JSON names the newest backup and a small age", typeof j.newest_backup === "string" && /^cr-backup-/.test(j.newest_backup) && j.age_hours >= 0 && j.age_hours < 1, r.out);
  r = chk(folderOk);
  check("plain output lists the checks", r.code === 0 && /ok\s+checksums/.test(r.out) && /ok\s+core tables/.test(r.out), r.out);
  r = chkDb(src, folderOk, ["--json"]);
  j = json(r);
  check(`database reachable + backup fine (${KIND}) -> exit 0 with 6 checks`, r.code === 0 && j.checks.length === 6 && j.checks[0].name === "database" && j.checks[0].ok, r.out + r.err);

  // ---------- backup folder problems ----------
  r = chk(path.join(tmp, "does-not-exist"), ["--json"]);
  check("backup folder missing -> exit 1", r.code === 1 && failedNames(r).includes("backup folder"), r.out + r.err);
  const emptyF = fs.mkdtempSync(path.join(tmp, "empty-"));
  r = chk(emptyF, ["--json"]);
  check("folder without any backup -> exit 1 'backup present'", r.code === 1 && failedNames(r).includes("backup present"), r.out);
  fs.mkdirSync(path.join(emptyF, "cr-backup-notatime")); fs.mkdirSync(path.join(emptyF, "random-dir")); fs.writeFileSync(path.join(emptyF, "cr-backup-20250101T000000Z"), "a file, not a directory");
  r = chk(emptyF, ["--json"]);
  check("wrongly named entries and a plain file are ignored -> still exit 1 'backup present'", r.code === 1 && failedNames(r).includes("backup present"), r.out);

  // ---------- freshness ----------
  const old = new Date(now.getTime() - 40 * 3_600_000);
  let f = folderWith(good, old);
  let d = path.join(f, stampName(old));
  await editManifest(d, (m) => { m.created_at = old.toISOString(); });
  r = chk(f, ["--json"]);
  check("backup 40 h old, limit 26 h -> exit 1, only 'freshness' fails", r.code === 1 && JSON.stringify(failedNames(r)) === '["freshness"]', r.out);
  r = chk(f, ["--max-age-hours", "48", "--json"]);
  check("same backup with --max-age-hours 48 -> exit 0", r.code === 0, r.out);
  const fut = new Date(now.getTime() + 5 * 3_600_000);
  f = folderWith(good, fut); d = path.join(f, stampName(fut));
  await editManifest(d, (m) => { m.created_at = fut.toISOString(); });
  r = chk(f, ["--json"]);
  check("backup dated 5 h in the future -> exit 1 (clock problem named)", r.code === 1 && failedNames(r).includes("freshness") && /future/.test(r.out), r.out);
  f = folderWith(good, now); d = path.join(f, stampName(now));
  await editManifest(d, (m) => { m.created_at = "yesterday-ish"; });
  r = chk(f, ["--json"]);
  check("created_at not a date -> exit 1", r.code === 1 && failedNames(r).includes("freshness"), r.out);

  // ---------- the newest directory is the one that counts ----------
  const t1 = new Date(now.getTime() - 3_600_000);
  f = folderWith(good, t1, now);
  flipByte(path.join(f, stampName(now), DBFILE));
  r = chk(f, ["--json"]);
  check("older good + newer corrupt -> exit 1 (an old good backup does not hide a bad newest)", r.code === 1 && failedNames(r).includes("checksums") && j.newest_backup !== undefined && json(r).newest_backup === stampName(now), r.out);
  f = folderWith(good, t1, now);
  flipByte(path.join(f, stampName(t1), DBFILE));
  r = chk(f, ["--json"]);
  check("older corrupt + newer good -> exit 0", r.code === 0, r.out);

  // ---------- corruption ----------
  for (const [label, file] of [["database file", DBFILE], ["audio.tgz", "audio.tgz"]]) {
    f = folderWith(good, now); flipByte(path.join(f, stampName(now), file));
    r = chk(f, ["--json"]);
    check(`one byte changed in ${label} -> exit 1, names the file`, r.code === 1 && failedNames(r).includes("checksums") && r.out.includes(file), r.out);
  }
  f = folderWith(good, now); fs.rmSync(path.join(f, stampName(now), "audio.tgz"));
  r = chk(f, ["--json"]); check("audio.tgz deleted -> exit 1", r.code === 1 && failedNames(r).includes("checksums"), r.out);
  f = folderWith(good, now); fs.rmSync(path.join(f, stampName(now), DBFILE));
  r = chk(f, ["--json"]); check("database file deleted -> exit 1", r.code === 1 && failedNames(r).includes("checksums"), r.out);
  f = folderWith(good, now); fs.rmSync(path.join(f, stampName(now), SUMS));
  r = chk(f, ["--json"]); check("SHA256SUMS deleted -> exit 1", r.code === 1 && failedNames(r).includes("checksums") && /missing/.test(r.out), r.out);
  f = folderWith(good, now); fs.writeFileSync(path.join(f, stampName(now), SUMS), "this is not a checksum file\n");
  r = chk(f, ["--json"]); check("SHA256SUMS malformed -> exit 1", r.code === 1 && failedNames(r).includes("checksums"), r.out);
  f = folderWith(good, now); { const p = path.join(f, stampName(now), SUMS); fs.appendFileSync(p, `${"a".repeat(64)}  ../../etc/passwd\n`); }
  r = chk(f, ["--json"]); check("SHA256SUMS naming a path outside the directory -> exit 1, file is not read", r.code === 1 && failedNames(r).includes("checksums") && /unsafe/.test(r.out), r.out);
  f = folderWith(good, now); { const p = path.join(f, stampName(now), SUMS); fs.writeFileSync(p, fs.readFileSync(p, "utf8").split("\n").filter((l) => !l.includes("audio.tgz")).join("\n")); }
  r = chk(f, ["--json"]); check("audio.tgz not listed in SHA256SUMS (unverified file) -> exit 1", r.code === 1 && /not listed/.test(r.out), r.out);
  f = folderWith(good, now); fs.rmSync(path.join(f, stampName(now), "manifest.json"));
  r = chk(f, ["--json"]); check("manifest.json deleted -> exit 1", r.code === 1 && failedNames(r).includes("manifest"), r.out);
  f = folderWith(good, now); fs.writeFileSync(path.join(f, stampName(now), "manifest.json"), "{ not json");
  r = chk(f, ["--json"]); check("manifest.json is not JSON -> exit 1 (and does not crash)", r.code === 1 && failedNames(r).includes("manifest"), r.out + r.err);
  f = folderWith(good, now); await editManifest(path.join(f, stampName(now)), (m) => { m.format = 99; });
  r = chk(f, ["--json"]); check("manifest with an unknown format number -> exit 1", r.code === 1 && failedNames(r).includes("manifest"), r.out);
  f = folderWith(good, now); await editManifest(path.join(f, stampName(now)), (m) => { m.db.file = "../evil"; });
  r = chk(f, ["--json"]); check("manifest naming an unexpected database file -> exit 1", r.code === 1 && failedNames(r).includes("manifest"), r.out);

  // ---------- empty core tables ----------
  f = folderWith(good, now); await editManifest(path.join(f, stampName(now)), (m) => { m.tables.users.rows = 0; });
  r = chk(f, ["--json"]); check("users table has 0 rows in the manifest -> exit 1 'core tables'", r.code === 1 && failedNames(r).includes("core tables") && /users/.test(r.out), r.out);
  f = folderWith(good, now); await editManifest(path.join(f, stampName(now)), (m) => { delete m.tables.schema_migrations; });
  r = chk(f, ["--json"]); check("a core table missing from the manifest -> exit 1", r.code === 1 && failedNames(r).includes("core tables"), r.out);
  r = chk(folderOk, ["--core-tables", "no_such_table", "--json"]); check("--core-tables naming a table that is not there -> exit 1", r.code === 1 && failedNames(r).includes("core tables"), r.out);
  r = chk(folderOk, ["--core-tables", "users,announcements,activity_log", "--json"]); check("--core-tables with several real tables -> exit 0", r.code === 0, r.out);
  // a REAL empty database (migrations only, no demo data)
  const emp = target("empty"); await createDb(emp);
  const se = seed(emp, false);
  const eb = backupTo(emp, path.join(tmp, "backups-empty"));
  check("a real database with no users backs up", se.status === 0 && eb.code === 0 && !!eb.dir, se.stderr + eb.err);
  r = chk(path.join(tmp, "backups-empty"), ["--json"]);
  check("backup of a database with no users -> exit 1 'core tables'", r.code === 1 && failedNames(r).includes("core tables"), r.out);
  r = chk(path.join(tmp, "backups-empty"), ["--core-tables", "schema_migrations", "--json"]);
  check("...but passes when only schema_migrations is a core table (so the rule is the manifest, not a guess)", r.code === 0, r.out);

  // ---------- warning from the backup's own consistency record ----------
  f = folderWith(good, now); await editManifest(path.join(f, stampName(now)), (m) => { m.consistency.rows_without_audio_count = 2; });
  r = chk(f, ["--json"]); check("rows without audio recorded in the manifest -> a warning, exit stays 0", r.code === 0 && json(r).warnings.length === 1, r.out);

  // ---------- the database half ----------
  if (KIND === "sqlite") {
    const nodb = { dataDir: path.join(tmp, "nodb"), url: `file:${path.join(tmp, "nodb", "x.db")}` };
    r = chkDb(nodb, folderOk, ["--json"]);
    check("SQLite file missing -> exit 1 'database'", r.code === 1 && failedNames(r).includes("database") && /not found/.test(r.out), r.out + r.err);
    fs.mkdirSync(nodb.dataDir, { recursive: true }); fs.writeFileSync(path.join(nodb.dataDir, "x.db"), crypto.randomBytes(5000));
    r = chkDb(nodb, folderOk, ["--json"]);
    check("SQLite file full of garbage -> exit 1 'database' (no crash)", r.code === 1 && failedNames(r).includes("database"), r.out + r.err);
    r = chkDb(nodb, folderOk, ["--skip-db", "--json"]);
    check("same bad database with --skip-db -> exit 0 (backup only)", r.code === 0, r.out);
    const before = fs.statSync(src.file).mtimeMs;
    chkDb(src, folderOk);
    check("the check opens the live SQLite file read-only (file not modified)", fs.statSync(src.file).mtimeMs === before);
  } else {
    const dead = new URL(src.url); dead.port = "1"; dead.password = "s3cret-Pw!x";
    r = cli("db-backup-check.mjs", ["--backup-dir", folderOk, "--database-url", dead.toString(), "--json"]);
    check("PostgreSQL unreachable (wrong port) -> exit 1 'database'", r.code === 1 && failedNames(r).includes("database"), r.out + r.err);
    check("the database password never appears in the output", !(r.out + r.err).includes("s3cret"), r.out + r.err);
    const missingDb = new URL(src.url); missingDb.pathname = "/no_such_database_zz";
    r = cli("db-backup-check.mjs", ["--backup-dir", folderOk, "--database-url", missingDb.toString(), "--json"]);
    check("PostgreSQL database does not exist -> exit 1", r.code === 1 && failedNames(r).includes("database"), r.out + r.err);
    const badPw = new URL(src.url); badPw.password = "wrong-pw-zz";
    r = cli("db-backup-check.mjs", ["--backup-dir", folderOk, "--database-url", badPw.toString(), "--json"]);
    check("PostgreSQL wrong password -> exit 1, password not printed", r.code === 1 && failedNames(r).includes("database") && !(r.out + r.err).includes("wrong-pw-zz"), r.out + r.err);
    r = cli("db-backup-check.mjs", ["--backup-dir", folderOk, "--database-url", "mysql://x/y"]);
    check("DATABASE_URL of an unsupported kind -> exit 2", r.code === 2, r.out + r.err);
  }

  // ---------- webhook ----------
  const hook = await startHook();
  try {
    r = await chkA(folderOk, ["--webhook", hook.url]);
    check("OK result: no webhook call by default", r.code === 0 && hook.hits.length === 0);
    r = await chkA(folderOk, ["--webhook", hook.url, "--webhook-on-ok"]);
    check("--webhook-on-ok: one call with status OK", r.code === 0 && hook.hits.length === 1 && hook.hits[0].status === "OK", JSON.stringify(hook.hits));
    hook.hits.length = 0;
    f = folderWith(good, now); flipByte(path.join(f, stampName(now), DBFILE));
    r = await chkA(f, ["--webhook", hook.url]);
    const h = hook.hits[0] || {};
    check("failing check: webhook gets status FAILED, exit_code 1, text naming the problem, host", r.code === 1 && hook.hits.length === 1 && h.status === "FAILED" && h.exit_code === 1 && /checksums/.test(h.text || "") && !!h.host, JSON.stringify(h));
    hook.hits.length = 0;
    r = await chkA(f, [], { CR_MONITOR_WEBHOOK: hook.url });
    check("webhook URL from CR_MONITOR_WEBHOOK works", r.code === 1 && hook.hits.length === 1);
    hook.state.status = 500;
    r = await chkA(f, ["--webhook", hook.url]);
    check("webhook answering 500: reported on stderr, exit code still 1 (the check status)", r.code === 1 && /WEBHOOK FAILED/.test(r.err), r.err);
    r = await chkA(f, ["--webhook", "http://127.0.0.1:1/x"]);
    check("webhook unreachable: reported, exit code still 1", r.code === 1 && /WEBHOOK FAILED/.test(r.err), r.err);
    const withPw = new URL(hook.url); withPw.username = "u"; withPw.password = "hookpass";
    r = await chkA(f, ["--webhook", withPw.toString()]);
    check("webhook failure message shows the origin only, not the credentials", !/hookpass/.test(r.out + r.err));
  } finally { await hook.close(); }

  console.log("");
  return summary(`db-backup-check (${KIND})`);
}

let okRun = false;
try { okRun = await main(); }
catch (e) { console.error("TEST ERROR:", e); }
finally {
  if (KIND === "postgres") { const c = await pgClient(ADMIN); for (const n of pgDbs) await c.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`).catch(() => {}); await c.end(); }
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(okRun ? 0 : 1);
