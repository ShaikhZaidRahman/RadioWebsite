// End-to-end test of scripts/ops/backup.mjs and restore.mjs. CR_TEST_DB=sqlite (default) | postgres (CR_TEST_PG_URL admin connection,
// default postgres://cr:crtest@127.0.0.1:5432/postgres; needs pg_dump/pg_restore on PATH). Run: npm run test:backup / test:backup:pg
// The source database is created by the REAL app code (scripts/backup-test-app.ts: migrations + demo seed + real audio files), extended with
// awkward data; every backup and restore is run through the real CLI (exit codes, stderr) in a child process.
import { spawn, spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { check, summary, sleep } from "./ops-testkit.mjs";
import { SUMS, diffFingerprints, fingerprintPg, fingerprintSqlite, hashTree, openSqlite, pgClient, writeSums } from "./ops/backup-lib.mjs";

const KIND = process.env.CR_TEST_DB || "sqlite";
const ADMIN = process.env.CR_TEST_PG_URL || "postgres://cr:crtest@127.0.0.1:5432/postgres";
const ROOT = path.resolve(import.meta.dirname, "..");
// Expected migration count is read from the migrations folder (it was a hard-coded 9 and went stale at migration 010/011).
const MIGRATION_COUNT = fs.readdirSync(path.join(ROOT, "migrations", KIND === "postgres" ? "postgres" : "sqlite")).filter((f) => /^\d+.*\.sql$/.test(f)).length;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-bktest-"));
const rand = () => crypto.randomBytes(4).toString("hex");
const pgDbs = [];
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");

// ---------- targets ----------
async function pgUrl(name) { const u = new URL(ADMIN); u.pathname = `/${name}`; return u.toString(); }
async function newTarget(label, { create = true } = {}) {
  const dataDir = path.join(tmp, label);
  if (KIND === "sqlite") return { dataDir, url: `file:${path.join(dataDir, "control-room.db")}`, file: path.join(dataDir, "control-room.db") };
  const name = `cr_bk_${label.replace(/\W/g, "")}_${rand()}`.toLowerCase();
  if (create) { const c = await pgClient(ADMIN); await c.query(`CREATE DATABASE ${name}`); await c.end(); pgDbs.push(name); }
  return { dataDir, url: await pgUrl(name), name };
}
const flags = (t) => ["--data-dir", t.dataDir, "--database-url", t.url];
function cli(script, args, env = {}) {
  const r = spawnSync("node", [path.join(ROOT, "scripts/ops", script), ...args], { cwd: ROOT, encoding: "utf8", env: { ...process.env, ...env } });
  return { code: r.status, out: r.stdout || "", err: r.stderr || "" };
}
const bk = (t, out, extra = []) => cli("backup.mjs", [...flags(t), "--out", out, ...extra]);
const rs = (dir, t, extra = []) => cli("restore.mjs", [dir, ...flags(t), ...extra]);
const backupDirOf = (r) => /Backup written: (.+)/.exec(r.out)?.[1]?.trim();

// ---------- uniform DB access ----------
async function conn(t) {
  if (KIND === "sqlite") {
    const raw = openSqlite(t.file);
    return { all: async (s, ...p) => raw.prepare(s).all(...p), run: async (s, ...p) => { raw.prepare(s).run(...p); },
      insertId: async (s, ...p) => Number(raw.prepare(s).run(...p).lastInsertRowid), fp: async () => fingerprintSqlite(raw), close: async () => raw.close() };
  }
  const c = await pgClient(t.url);
  const pgSql = (s) => { let i = 0; return s.replace(/\?/g, () => `$${++i}`); };
  return { all: async (s, ...p) => (await c.query(pgSql(s), p)).rows, run: async (s, ...p) => { await c.query(pgSql(s), p); },
    insertId: async (s, ...p) => Number((await c.query(pgSql(s) + " RETURNING id", p)).rows[0].id), fp: async () => fingerprintPg(c), close: async () => c.end() };
}
const tableCount = async (t) => { const q = await conn(t); try { return KIND === "sqlite" ? (await q.all("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'")).length
  : (await q.all("SELECT table_name FROM information_schema.tables WHERE table_schema='public'")).length; } finally { await q.close(); } };
const fpOf = async (t) => { const q = await conn(t); try { return await q.fp(); } finally { await q.close(); } };
const audioHashes = (t) => hashTree(path.join(t.dataDir, "audio"));
const imageHashes = (t) => hashTree(path.join(t.dataDir, "images"), "", "images");
const appCheck = (t) => {
  const r = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), ["scripts/backup-test-app.ts", "check"], { cwd: ROOT, encoding: "utf8",
    env: { ...process.env, DATA_DIR: t.dataDir, DATABASE_URL: t.url, SEED_DEMO_DATA: "false", NODE_ENV: "development" } });
  try { return JSON.parse(r.stdout.trim().split("\n").pop()); } catch { return { error: (r.stderr || r.stdout).slice(0, 300) }; }
};
const copyDir = (from, to) => fs.cpSync(from, to, { recursive: true });
const flipByte = (file, at = 100) => { const b = fs.readFileSync(file); b[at % b.length] ^= 0xff; fs.writeFileSync(file, b); };
const resum = (dir) => { fs.rmSync(path.join(dir, SUMS)); return writeSums(dir, fs.readdirSync(dir).filter((f) => f !== SUMS)); };

async function main() {
  console.log(`backup/restore test, database: ${KIND}`);
  // ---------- source: real app seed + awkward data ----------
  const src = await newTarget("src");
  fs.mkdirSync(src.dataDir, { recursive: true });
  const seed = spawnSync(path.join(ROOT, "node_modules/.bin/tsx"), ["scripts/backup-test-app.ts", "seed"], { cwd: ROOT, encoding: "utf8",
    env: { ...process.env, DATA_DIR: src.dataDir, DATABASE_URL: src.url, SEED_DEMO_DATA: "true", NODE_ENV: "development" } });
  check("source created by the app code (migrations + demo seed)", seed.status === 0, seed.stderr.slice(0, 300));
  const S = await conn(src);
  const bigAudio = crypto.randomBytes(300_000), bigName = `${crypto.randomUUID()}.mp3`;
  fs.writeFileSync(path.join(src.dataDir, "audio", bigName), bigAudio);
  const weird = 'Zażółć "gęślą" jaźń — 日本語 ✓\nsecond line; \'quote\' \\ backslash';
  const now = new Date().toISOString();
  await S.run("INSERT INTO announcements (title, description, category, filename, mime, size_bytes, duration_sec, status, source, created_by, created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    weird, "", "General", bigName, "audio/mpeg", bigAudio.length, null, "active", "upload", "Admin Priya", now);
  await S.run("INSERT INTO song_requests (song, artist, requester_name, message, status, created_at, contact) VALUES (?,?,?,?,?,?,?)", "Song ü", "", "Ravi", "hi\nthere", "pending", now, "ravi@example.edu");
  await S.run("INSERT INTO song_requests (song, artist, requester_name, message, status, created_at, contact) VALUES (?,?,?,?,?,?,?)", "Another", "Band", "", "", "approved", now, "");
  await S.run("INSERT INTO shows (slug, title, description, schedule_text, status, updated_at) VALUES (?,?,?,?,?,?)", "morning", "Morning Mix", "d", "Mon 8", "published", now);
  await S.run("INSERT INTO rjs (slug, name, bio, status, updated_at) VALUES (?,?,?,?,?)", "maya", "RJ Maya", "bio", "hidden", now);
  await S.run("INSERT INTO podcasts (slug, title, description, url, status, updated_at) VALUES (?,?,?,?,?,?)", "p1", "Pod", "d", "https://example.edu/p1", "published", now);
  await S.run("INSERT INTO revoked_sessions (jti, expires_at) VALUES (?, ?)", "jti-1", Date.now() + 3600_000);
  // part 9: pictures (A1). Real PNG bytes, random names, referenced from the rows like the app does.
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  fs.mkdirSync(path.join(src.dataDir, "images"), { recursive: true });
  const imgA = `${crypto.randomBytes(16).toString("hex")}.png`, imgB = `${crypto.randomBytes(16).toString("hex")}.png`;
  fs.writeFileSync(path.join(src.dataDir, "images", imgA), PNG); fs.writeFileSync(path.join(src.dataDir, "images", imgB), Buffer.concat([PNG, Buffer.from("x")]));
  await S.run("UPDATE rjs SET image = ? WHERE slug = ?", imgA, "maya"); await S.run("UPDATE shows SET image = ? WHERE slug = ?", imgB, "morning");
  await S.run("UPDATE random_settings SET enabled = 1, timezone = ?, next_due_at = ? WHERE id = 1", "Asia/Kolkata", 1_700_000_000_123);
  const deletedLogId = await S.insertId("INSERT INTO activity_log (ts, operator, action, status, detail) VALUES (?,?,?,?,?)", now, "tester", "temp", "ok", "inserted then deleted: tests that id counters survive");
  await S.run("DELETE FROM activity_log WHERE id = ?", deletedLogId);
  const srcFp = await S.fp();
  const srcRows = Object.values(srcFp).reduce((s, x) => s + x.rows, 0);
  check("source has seed + extra rows in every kind of table", srcFp.users.rows === 3 && srcFp.announcements.rows === 6 && srcFp.song_requests.rows === 2 && srcFp.activity_log.rows >= 8, JSON.stringify(Object.fromEntries(Object.entries(srcFp).map(([k, v]) => [k, v.rows]))));
  const srcImages = await imageHashes(src);
  check("source images: 2 pictures", srcImages.length === 2);
  const srcAudio = await audioHashes(src);
  check("source audio: 5 seeded files + the 300 kB upload", srcAudio.length === 6);

  // ---------- usage errors ----------
  check("backup: unknown option -> exit 2", cli("backup.mjs", ["--bogus"]).code === 2);
  check("backup: option without a value -> exit 2", cli("backup.mjs", ["--out"]).code === 2);
  check("restore: no backup directory -> exit 2", cli("restore.mjs", []).code === 2);
  check("restore: not a directory -> exit 2", rs(path.join(tmp, "nope"), src, ["--yes"]).code === 2);

  // ---------- backup ----------
  const out = path.join(tmp, "backups");
  const b1 = bk(src, out);
  const dir1 = backupDirOf(b1);
  check("backup exits 0 and names the directory", b1.code === 0 && !!dir1 && fs.existsSync(dir1), b1.err + b1.out);
  const dbName = KIND === "sqlite" ? "database.sqlite" : "database.dump";
  const names = fs.readdirSync(dir1).sort();
  check("directory holds exactly: database, audio.tgz, images.tgz, manifest.json, SHA256SUMS", JSON.stringify(names) === JSON.stringify([dbName, "audio.tgz", "images.tgz", "manifest.json", SUMS].sort()), names.join(","));
  const mode = (p) => (fs.statSync(p).mode & 0o777).toString(8);
  check("permissions: directory 700, files 600", mode(dir1) === "700" && names.every((n) => mode(path.join(dir1, n)) === "600"), names.map((n) => mode(path.join(dir1, n))).join(","));
  const man = JSON.parse(fs.readFileSync(path.join(dir1, "manifest.json"), "utf8"));
  check("manifest: kind, migrations, per-table fingerprints equal the source", man.db.kind === KIND && man.db.migrations_applied.length === MIGRATION_COUNT && diffFingerprints(srcFp, man.tables).length === 0, JSON.stringify(diffFingerprints(srcFp, man.tables)));
  check("manifest: audio list equals the source files (name, size, sha256)", JSON.stringify(man.audio.files) === JSON.stringify(srcAudio));
  check("manifest: images list equals the source pictures (name, size, sha256)", JSON.stringify(man.images?.files) === JSON.stringify(srcImages) && man.images.archive === "images.tgz", JSON.stringify(man.images));
  check("images.tgz is listed in SHA256SUMS", /images\.tgz/.test(fs.readFileSync(path.join(dir1, SUMS), "utf8")));
  check("manifest: consistency clean (every row has its audio)", man.consistency.rows_without_audio_count === 0 && man.consistency.audio_files_without_row === 0);
  const textFiles = ["manifest.json", SUMS].map((f) => fs.readFileSync(path.join(dir1, f), "utf8")).join("");
  check("no password or connection string in manifest or checksums", !/crtest|postgres:\/\/|password/i.test(textFiles.replace(/password_hash/g, "")));
  check("a second backup in the same second does not overwrite (distinct directories)", (await (async () => { await sleep(1100); return backupDirOf(bk(src, out)); })()) !== dir1);

  // ---------- restore into a fresh target ----------
  const dstA = await newTarget("dstA");
  const noYes = rs(dir1, dstA);
  check("restore without --yes: verifies, changes nothing, exit 2", noYes.code === 2 && /verified/.test(noYes.err) && !fs.existsSync(dstA.dataDir) && (KIND === "sqlite" || (await tableCount(dstA)) === 0), noYes.err);
  const r1 = rs(dir1, dstA, ["--yes"]);
  check("restore --yes into an empty target: exit 0", r1.code === 0, r1.err + r1.out);
  check("restored database equals the source (every table: rows + content hash)", diffFingerprints(srcFp, await fpOf(dstA)).length === 0);
  check("restored audio equals the source byte for byte", JSON.stringify(await audioHashes(dstA)) === JSON.stringify(srcAudio));
  check("restored images equal the source byte for byte", JSON.stringify(await imageHashes(dstA)) === JSON.stringify(srcImages));
  const app = appCheck(dstA);
  check("the app itself opens the restored data: 3 users, 6 announcements, every audio file present, all migrations", app.users === 3 && app.announcements === 6 && app.missingAudio === 0 && app.migrations === MIGRATION_COUNT, JSON.stringify(app));
  const D = await conn(dstA);
  const newId = await D.insertId("INSERT INTO activity_log (ts, operator, action, status, detail) VALUES (?,?,?,?,?)", now, "after-restore", "x", "ok", "");
  await D.close();
  check("id counters survive: the next log id is above the one deleted before the backup", newId > deletedLogId, `${newId} vs ${deletedLogId}`);
  if (KIND === "sqlite") check("restored SQLite file is mode 600 and no temp or stage leftovers", (fs.statSync(dstA.file).mode & 0o777) === 0o600 && !fs.readdirSync(dstA.dataDir).some((f) => /\.tmp$|^\.restore-/.test(f)), fs.readdirSync(dstA.dataDir).join(","));
  else check("no stage leftovers in the data dir", !fs.readdirSync(dstA.dataDir).some((f) => /^\.restore-/.test(f)));

  // ---------- refusal to overwrite, then --force ----------
  const before = await fpOf(dstA);
  const again = rs(dir1, dstA, ["--yes"]);
  check("restore over an existing target without --force: exit 2, nothing changed", again.code === 2 && /--force/.test(again.err) && diffFingerprints(before, await fpOf(dstA)).length === 0, again.err);
  const D2 = await conn(dstA);
  await D2.run("DELETE FROM song_requests"); await D2.run("UPDATE users SET display_name = 'tampered' WHERE id = 1");
  await D2.close();
  fs.writeFileSync(path.join(dstA.dataDir, "audio", "junk.wav"), "junk"); fs.writeFileSync(path.join(dstA.dataDir, "images", "junk.png"), "junk"); fs.rmSync(path.join(dstA.dataDir, "audio", srcAudio[0].name));
  const forced = rs(dir1, dstA, ["--yes", "--force"]);
  check("restore --yes --force over a modified target: exit 0", forced.code === 0, forced.err + forced.out);
  check("target is back to the backup (database and audio)", diffFingerprints(srcFp, await fpOf(dstA)).length === 0 && JSON.stringify(await audioHashes(dstA)) === JSON.stringify(srcAudio));
  const aside = fs.readdirSync(dstA.dataDir).filter((f) => /\.pre-restore-/.test(f));
  check("the old audio was moved aside, not deleted (contains the junk file)", aside.some((f) => f.startsWith("audio.pre-restore-") && fs.existsSync(path.join(dstA.dataDir, f, "junk.wav"))), aside.join(","));
  check("the old images were moved aside, not deleted, and the restored images equal the source", aside.some((f) => f.startsWith("images.pre-restore-") && fs.existsSync(path.join(dstA.dataDir, f, "junk.png"))) && JSON.stringify(await imageHashes(dstA)) === JSON.stringify(srcImages), aside.join(","));
  if (KIND === "sqlite") check("the old SQLite database was moved aside, not deleted (still has the tampering)", aside.some((f) => f.startsWith("control-room.db.pre-restore-")), aside.join(","));

  // ---------- wrong database kind ----------
  const other = KIND === "sqlite" ? ["--database-url", "postgres://u:p@127.0.0.1:1/x"] : ["--database-url", `file:${path.join(tmp, "x.db")}`];
  const kindMix = cli("restore.mjs", [dir1, "--data-dir", path.join(tmp, "kindmix"), ...other, "--yes"]);
  check("restore across database kinds is refused (exit 2) before anything is touched", kindMix.code === 2 && /kind|not supported/.test(kindMix.err) && !fs.existsSync(path.join(tmp, "kindmix")), kindMix.err);

  // ---------- tampering (all of these must fail with exit 1 and touch nothing) ----------
  const untouched = async (label, t) => { const none = KIND === "sqlite" ? !fs.existsSync(t.file) : (await tableCount(t)) === 0; return none && !fs.existsSync(path.join(t.dataDir, "audio")); };
  for (const [label, mutate, expect] of [
    ["a flipped byte in audio.tgz", (d) => flipByte(path.join(d, "audio.tgz")), /CHECKSUM MISMATCH/],
    ["a flipped byte in the database file", (d) => flipByte(path.join(d, dbName), 200), /CHECKSUM MISMATCH/],
    ["an edited manifest.json", (d) => fs.writeFileSync(path.join(d, "manifest.json"), fs.readFileSync(path.join(d, "manifest.json"), "utf8").replace('"format": 1', '"format": 1 ')), /CHECKSUM MISMATCH/],
    ["a missing manifest.json", (d) => fs.rmSync(path.join(d, "manifest.json")), /missing/],
    ["a missing SHA256SUMS", (d) => fs.rmSync(path.join(d, SUMS)), /SHA256SUMS is missing/],
    ["a flipped byte in images.tgz", (d) => flipByte(path.join(d, "images.tgz"), 30), /CHECKSUM MISMATCH/],
    ["a missing images.tgz while SHA256SUMS lists it", (d) => fs.rmSync(path.join(d, "images.tgz")), /missing/],
    ["a missing audio.tgz", (d) => fs.rmSync(path.join(d, "audio.tgz")), /missing/],
    ["a truncated database file", (d) => fs.truncateSync(path.join(d, dbName), 100), /CHECKSUM MISMATCH/],
    ["an extra file listed in SHA256SUMS", (d) => fs.appendFileSync(path.join(d, SUMS), `${"0".repeat(64)}  extra.bin\n`), /must list exactly/],
    ["a path-traversal name in SHA256SUMS", (d) => fs.appendFileSync(path.join(d, SUMS), `${"0".repeat(64)}  ../x\n`), /malformed/],
  ]) {
    const d = path.join(tmp, `bad-${rand()}`); copyDir(dir1, d); await mutate(d);
    const t = await newTarget("tam" + rand());
    const r = rs(d, t, ["--yes"]);
    check(`tamper: ${label} -> exit 1, nothing restored`, r.code === 1 && expect.test(r.err) && (await untouched(label, t)), `${r.code} ${r.err.trim()}`);
  }
  // an attacker who also rewrites SHA256SUMS (the checksums only detect accidents and casual edits): the manifest cross-checks still hold the line
  {
    const d = path.join(tmp, `forged-db-${rand()}`); copyDir(dir1, d);
    const m = JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8")); m.tables.announcements.sha256 = "0".repeat(64);
    fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify(m)); await resum(d);
    const t = await newTarget("forgedb"); const r = rs(d, t, ["--yes"]);
    check("forged table fingerprint (SHA256SUMS rewritten too) -> exit 1, audio not touched" + (KIND === "sqlite" ? ", database not installed" : ""),
      r.code === 1 && /does not match the manifest|DOES NOT MATCH/i.test(r.err) && !fs.existsSync(path.join(t.dataDir, "audio")) && (KIND !== "sqlite" || !fs.existsSync(t.file)), r.err.trim());
    const d2 = path.join(tmp, `forged-audio-${rand()}`); copyDir(dir1, d2);
    const m2 = JSON.parse(fs.readFileSync(path.join(d2, "manifest.json"), "utf8")); m2.audio.files[0].sha256 = "f".repeat(64);
    fs.writeFileSync(path.join(d2, "manifest.json"), JSON.stringify(m2)); await resum(d2);
    const t2 = await newTarget("forgeaud"); const r2 = rs(d2, t2, ["--yes"]);
    const d3 = path.join(tmp, `forged-img-${rand()}`); copyDir(dir1, d3);
    const m3 = JSON.parse(fs.readFileSync(path.join(d3, "manifest.json"), "utf8")); m3.images.files[0].sha256 = "e".repeat(64);
    fs.writeFileSync(path.join(d3, "manifest.json"), JSON.stringify(m3)); await resum(d3);
    const t3 = await newTarget("forgeimg"); const r3 = rs(d3, t3, ["--yes"]);
    check("forged image hash (SHA256SUMS rewritten too) -> exit 1, images not installed", r3.code === 1 && /do(es)? not match the manifest/.test(r3.err) && !fs.existsSync(path.join(t3.dataDir, "images")) && (await untouched("forgeimg", t3)), r3.err.trim());
    check("forged audio hash (SHA256SUMS rewritten too) -> exit 1 before the database is touched", r2.code === 1 && /does not match the manifest/.test(r2.err) && (await untouched("forgeaud", t2)), r2.err.trim());
  }
  // hostile audio archives with VALID checksums: the archive check itself must refuse them
  const hostile = path.join(tmp, "hostile"); fs.mkdirSync(path.join(hostile, "audio"), { recursive: true }); fs.writeFileSync(path.join(hostile, "audio", "a.wav"), "x"); fs.writeFileSync(path.join(hostile, "other.txt"), "x");
  fs.symlinkSync("/etc/passwd", path.join(hostile, "audio", "link"));
  const mk = (name, args) => { const d = path.join(tmp, `evil-${name}`); copyDir(dir1, d); fs.rmSync(path.join(d, "audio.tgz")); const r = spawnSync("tar", ["-czf", path.join(d, "audio.tgz"), ...args], { cwd: hostile }); return { d, ok: r.status === 0, err: String(r.stderr) }; };
  for (const [name, args, expect] of [
    ["symlink", ["audio"], /link or special/],
    ["dotdot", ["--transform", "s,^audio/a.wav$,audio/../evil.wav,", "audio/a.wav"], /escapes the target/],
    ["absolute", ["-P", "--transform", `s,^audio/a.wav$,${tmp}/evil-abs.wav,`, "audio/a.wav"], /escapes the target|outside audio/],
    ["outside", ["other.txt"], /outside audio/],
  ]) {
    const e = mk(name, args); if (!e.ok) { check(`could not build hostile archive '${name}': ${e.err}`, false); continue; }
    await resum(e.d);
    const t = await newTarget("evil"); const r = rs(e.d, t, ["--yes"]);
    check(`hostile audio archive (${name}) with valid checksums -> exit 1, nothing written`, r.code === 1 && expect.test(r.err) && (await untouched(name, t)) && !fs.existsSync(path.join(tmp, "evil.wav")) && !fs.existsSync(path.join(tmp, "evil-abs.wav")), r.err.trim());
  }

  // ---------- backup consistency check, failure cleanliness, secrets ----------
  const victim = path.join(src.dataDir, "audio", bigName); const keep = fs.readFileSync(victim); fs.rmSync(victim);
  const outC = path.join(tmp, "backups-c");
  const c1 = bk(src, outC); const c1dir = backupDirOf(c1); const cm = JSON.parse(fs.readFileSync(path.join(c1dir, "manifest.json"), "utf8"));
  check("a row whose audio file is gone: backup completes, warns, records it in the manifest", c1.code === 0 && /WARNING/.test(c1.err) && cm.consistency.rows_without_audio_count === 1 && cm.consistency.rows_without_audio[0].filename === bigName, c1.err);
  await sleep(1100);
  const strict = bk(src, outC, ["--strict"]);
  check("--strict turns that warning into exit 1 (the backup is still written)", strict.code === 1 && /WARNING/.test(strict.err) && fs.readdirSync(outC).length === 2, strict.err);
  fs.writeFileSync(victim, keep);
  const outF = path.join(tmp, "backups-f");
  const badSrc = KIND === "sqlite" ? { dataDir: src.dataDir, url: `file:${path.join(tmp, "missing.db")}` } : { dataDir: src.dataDir, url: (await pgUrl("x")).replace(/\/\/[^@]*@/, "//cr:SECRETPW@").replace(":5432", ":1") };
  const fail = bk(badSrc, outF);
  check("backup of an unreachable database: exit 1, no half-written directory, password not echoed", fail.code === 1 && (!fs.existsSync(outF) || fs.readdirSync(outF).length === 0) && !/SECRETPW/.test(fail.err + fail.out), fail.err.trim());
  if (KIND === "postgres") {
    const wrong = new URL(src.url); wrong.password = "SECRETPW";
    const f2 = bk({ dataDir: src.dataDir, url: wrong.toString() }, outF);
    check("wrong password: exit 1, no directory left, password not echoed", f2.code === 1 && (!fs.existsSync(outF) || fs.readdirSync(outF).length === 0) && !/SECRETPW/.test(f2.err + f2.out), f2.err.trim());
  }

  // hostile images archive with VALID checksums (symlink) is refused
  {
    const hostileI = path.join(tmp, "hostile-img"); fs.mkdirSync(path.join(hostileI, "images"), { recursive: true }); fs.symlinkSync("/etc/passwd", path.join(hostileI, "images", "link"));
    const d = path.join(tmp, `evil-img-${rand()}`); copyDir(dir1, d); fs.rmSync(path.join(d, "images.tgz"));
    spawnSync("tar", ["-czf", path.join(d, "images.tgz"), "images"], { cwd: hostileI });
    const m = JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8")); fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify(m)); await resum(d);
    const t = await newTarget("evilimg"); const r = rs(d, t, ["--yes"]);
    check("hostile images archive (symlink) with valid checksums -> exit 1, nothing written", r.code === 1 && /link or special|does not match/.test(r.err) && (await untouched("evilimg", t)) && !fs.existsSync(path.join(t.dataDir, "images")), r.err.trim());
  }
  // a backup made BEFORE images existed (no images.tgz, no manifest.images) still restores and leaves the target's images alone
  {
    const d = path.join(tmp, `old-format-${rand()}`); copyDir(dir1, d); fs.rmSync(path.join(d, "images.tgz"));
    const m = JSON.parse(fs.readFileSync(path.join(d, "manifest.json"), "utf8")); delete m.images; fs.writeFileSync(path.join(d, "manifest.json"), JSON.stringify(m)); await resum(d);
    const t = await newTarget("oldfmt"); fs.mkdirSync(path.join(t.dataDir, "images"), { recursive: true }); fs.writeFileSync(path.join(t.dataDir, "images", "keep.png"), PNG);
    const r = rs(d, t, ["--yes"]);
    check("old-format backup (no images) restores; the target's existing images are left untouched", r.code === 0 && fs.existsSync(path.join(t.dataDir, "images", "keep.png")), r.err + r.out);
  }

  // ---------- no audio at all ----------
  const noAudio = { ...src, dataDir: path.join(tmp, "noaudio") }; fs.mkdirSync(noAudio.dataDir, { recursive: true });
  const outN = path.join(tmp, "backups-n"); const bn = bk(noAudio, outN, []); const dn = backupDirOf(bn);
  check("backup when the audio directory does not exist: exit 0, empty archive, (rows without audio are reported)", bn.code === 0 && JSON.parse(fs.readFileSync(path.join(dn, "manifest.json"), "utf8")).audio.files.length === 0 && /WARNING/.test(bn.err), bn.err);
  const dstN = await newTarget("dstN"); const rn = rs(dn, dstN, ["--yes"]);
  check("...and restores to an empty audio directory", rn.code === 0 && fs.existsSync(path.join(dstN.dataDir, "audio")) && fs.readdirSync(path.join(dstN.dataDir, "audio")).length === 0, rn.err);

  // ---------- online backup while the app writes ----------
  let stop = false, written = 0;
  const writer = (async () => { const W = await conn(src); try { while (!stop) { await W.run("INSERT INTO activity_log (ts, operator, action, status, detail) VALUES (?,?,?,?,?)", new Date().toISOString(), "writer", "load", "ok", "r" + written); written++; await sleep(2); } } finally { await W.close(); } })();
  await sleep(100);
  const outL = path.join(tmp, "backups-live"); const live = await new Promise((res) => { const r = { out: "", err: "" }; const p = spawn("node", [path.join(ROOT, "scripts/ops/backup.mjs"), ...flags(src), "--out", outL], { cwd: ROOT }); p.stdout.on("data", (d) => (r.out += d)); p.stderr.on("data", (d) => (r.err += d)); p.on("close", (c) => res({ ...r, code: c })); });
  stop = true; await writer;
  check(`online backup while another connection inserts (${written} rows written meanwhile): exit 0`, live.code === 0 && written > 20, live.err + live.out);
  const dstL = await newTarget("dstL"); const rl = rs(backupDirOf(live), dstL, ["--yes"]);
  check("...and that backup restores and verifies (database file/dump and manifest are one consistent snapshot)", rl.code === 0, rl.err + rl.out);
  await S.close();

  console.log("");
  return summary(`backup/restore (${KIND})`);
}

let okRun = false;
try { okRun = await main(); }
catch (e) { console.error("TEST ERROR:", e); }
finally {
  if (KIND === "postgres") { const c = await pgClient(ADMIN); for (const n of pgDbs) await c.query(`DROP DATABASE IF EXISTS ${n} WITH (FORCE)`).catch(() => {}); await c.end(); }
  fs.rmSync(tmp, { recursive: true, force: true });
}
process.exit(okRun ? 0 : 1);
