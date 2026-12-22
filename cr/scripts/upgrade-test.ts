// Upgrade of a database that already HOLDS DATA from migrations 001-011 to the current set, against a REAL `next start` (needs `npm run build`).
// Run: npm run test:upgrade (SQLite) | npm run test:upgrade:pg (PostgreSQL; needs pg_dump/pg_restore on PATH).
// 1. The old database is built by the app's own getDb()/migrate(), run from a folder that holds only 001-011, then filled (every table).
// 2. It is backed up with scripts/ops/backup.mjs. 3. `next start` upgrades it (that is what the app does on first start).
// 4. Every table's rows are compared with before; a second start must change nothing; login and picture upload must work on the old rows.
// 5. The pre-upgrade backup is restored over the upgraded database (scripts/ops/restore.mjs --force) and upgraded again.
// The queue worker is off (WORKER_MODE=external), so any change seen comes from the upgrade itself.
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, spawnSync, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const CR = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-upg-"));
const data = path.join(tmp, "data"), backups = path.join(tmp, "backups");
process.env.DATA_DIR = data; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex"), RD = crypto.randomBytes(24).toString("hex"), PW = "Correct-horse-battery-1";
const CONTENT = ["rjs", "shows", "podcasts"] as const;
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let server: ChildProcess | null = null;
const killNow = () => { if (server) try { process.kill(-server.pid!, "SIGKILL"); } catch { /* gone */ } };

type Row = Record<string, unknown>;
type Snapshot = Record<string, Row[]>;

/** Reads through a fresh, separate connection (never the app's getDb(), which would migrate what we are inspecting). */
async function snapshot(kind: "sqlite" | "postgres", url: string): Promise<Snapshot> {
  const sorted = (rows: Row[]) => rows.map((r) => Object.fromEntries(Object.entries(r).sort(([a], [b]) => (a < b ? -1 : 1)))).sort((a, b) => (JSON.stringify(a) < JSON.stringify(b) ? -1 : 1));
  const out: Snapshot = {};
  if (kind === "sqlite") {
    const sqlite = (process as any).getBuiltinModule("node:sqlite");
    const raw = new sqlite.DatabaseSync(url.slice(5));
    try {
      for (const t of raw.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all()) out[t.name] = sorted(raw.prepare(`SELECT * FROM "${t.name}"`).all());
    } finally { raw.close(); }
  } else {
    const { Client } = await import("pg");
    const c = new Client({ connectionString: url }); await c.connect();
    try {
      const tables = await c.query("SELECT table_name FROM information_schema.tables WHERE table_schema='public' AND table_type='BASE TABLE' ORDER BY table_name");
      for (const t of tables.rows) out[t.table_name] = sorted((await c.query(`SELECT * FROM public."${t.table_name}"`)).rows);
    } finally { await c.end(); }
  }
  return out;
}

/** The names of the tables that differ, so a failure says where to look. */
const differences = (a: Snapshot, b: Snapshot) => [...new Set([...Object.keys(a), ...Object.keys(b)])].filter((t) => JSON.stringify(a[t]) !== JSON.stringify(b[t]));

/** Builds the database as the old release left it: the app's own migrate(), but only the files up to 011. */
async function buildOldDatabase(kind: "sqlite" | "postgres", baseline: string[]) {
  const old = path.join(tmp, "old-release");
  fs.mkdirSync(path.join(old, "migrations", kind), { recursive: true });
  for (const f of baseline) fs.copyFileSync(path.join(CR, "migrations", kind, f), path.join(old, "migrations", kind, f));
  const { getDb, closeDb } = await import("../src/lib/db");
  const { hashPassword } = await import("../src/lib/crypto");
  const { config } = await import("../src/lib/config");
  process.chdir(old);
  let db;
  try { db = await getDb(); } finally { process.chdir(CR); }

  const at = (min: number) => new Date(Date.UTC(2026, 10, 20, 9, 0) + min * 60_000).toISOString();
  const users: number[] = [];
  for (const [u, name, role, force] of [["upg-admin", "Priya Sen", "admin", 1], ["upg-operator", "Arjun Das", "operator", 0], ["upg-rj", "মায়া রায়", "rj", 0]] as const)
    users.push(await db.insert("INSERT INTO users (username, display_name, role, password_hash, can_force, created_at) VALUES (?,?,?,?,?,?)", u, name, role, hashPassword(PW), force, at(users.length)));

  const clips: number[] = [];
  for (let i = 0; i < 12; i++) {
    const file = `${crypto.randomUUID()}.wav`;
    const bytes = crypto.randomBytes(400 + i);
    fs.writeFileSync(path.join(config.audioDir, file), bytes);
    clips.push(await db.insert("INSERT INTO announcements (title, description, category, filename, mime, size_bytes, duration_sec, status, source, created_by, created_at, random_enabled, expires_on) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      `Clip ${i}: library "closes" early, ঘোষণা`, i % 3 ? "Some details.\nSecond line." : "", ["General", "Safety", "Events"][i % 3], file, "audio/wav", bytes.length, i % 4 ? 6.25 + i : null,
      ["active", "draft", "archived"][i % 3], i % 2 ? "upload" : "tts", "Priya Sen", at(10 + i), i % 5 === 0 ? 1 : 0, i % 6 === 0 ? "2027-03-31" : null));
  }

  for (let i = 0; i < 30; i++) {
    const status = ["completed", "cancelled", "failed", "completed"][i % 4];
    await db.run("INSERT INTO queue (announcement_id, title, destination, priority, requested_by, created_at, status, result, duration_sec, mode, started_at, finished_at, dispatched_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
      i % 7 ? clips[i % clips.length] : null, `Clip ${i % 12}`, ["PA_ONLY", "WEB_ONLY", "BOTH"][i % 3], i % 5 ? "normal" : "priority", "Arjun Das", at(100 + i), status, i % 4 === 2 ? "Engine offline" : null, 8.5, i % 2 ? "live" : "simulated", at(101 + i), at(102 + i), i % 2 ? at(101 + i) : null);
  }
  for (let i = 0; i < 8; i++)
    await db.run("INSERT INTO schedule (announcement_id, title, destination, priority, run_at, created_by, created_at, status, created_by_user_id) VALUES (?,?,?,?,?,?,?,?,?)",
      clips[i], `Clip ${i}`, "BOTH", "normal", at(60 * 24 * 400 + i), "Priya Sen", at(200 + i), ["scheduled", "queued", "cancelled", "skipped"][i % 4], users[i % 2]);
  for (let i = 0; i < 150; i++)
    await db.run("INSERT INTO activity_log (ts, operator, action, announcement_title, destination, priority, status, detail) VALUES (?,?,?,?,?,?,?,?)",
      at(300 + i), ["Priya Sen", "Arjun Das", "unknown"][i % 3], ["login", "trigger", "cancel", "activate"][i % 4], i % 2 ? `Clip ${i % 12}` : null, i % 2 ? "BOTH" : null, i % 2 ? "normal" : null, i % 9 ? "success" : "failed", `Entry ${i}: detail with 'quotes' and ?-free text`);

  for (let i = 0; i < 4; i++)
    await db.run("INSERT INTO rjs (slug, name, bio, status, updated_at, social) VALUES (?,?,?,?,?,?)", `rj-${i}`, `RJ ${["Maya", "Rohit", "ঋতু", "Sana"][i]}`, i % 2 ? "Morning voice of the campus.\nLoves retro." : "", i === 3 ? "hidden" : "published", at(500 + i), i ? "" : "Instagram https://instagram.com/ileadradio");
  for (let i = 0; i < 6; i++)
    await db.run("INSERT INTO shows (slug, title, description, schedule_text, status, updated_at, rj_slug, category, social) VALUES (?,?,?,?,?,?,?,?,?)", `show-${i}`, `Show ${i}`, "Talk and music", "Mon-Fri 08:00-09:00; Sat 21:00-23:00", i === 5 ? "hidden" : "published", at(520 + i), `rj-${i % 4}`, i % 2 ? "Music" : "", "");
  for (let i = 0; i < 9; i++)
    await db.run("INSERT INTO podcasts (slug, title, description, url, status, updated_at, show_slug, rj_slug, category, published_on, duration_sec) VALUES (?,?,?,?,?,?,?,?,?,?,?)", `pod-${i}`, `Episode ${i}`, "A conversation", `https://media.ileadradio.in/e${i}.mp3`, i === 8 ? "hidden" : "published", at(540 + i), `show-${i % 6}`, `rj-${i % 4}`, "Interviews", "2026-11-0" + (1 + (i % 9)), String(600 + i));
  for (let i = 0; i < 25; i++)
    await db.run("INSERT INTO song_requests (song, artist, requester_name, message, status, created_at, moderated_by, moderated_at, note, contact) VALUES (?,?,?,?,?,?,?,?,?,?)",
      `Song ${i}`, i % 3 ? "Artist" : "", i % 2 ? "Listener" : "", i % 4 ? "For my friends" : "", ["pending", "approved", "rejected", "played"][i % 4], at(600 + i), i % 4 ? "Arjun Das" : null, i % 4 ? at(601 + i) : null, i % 8 === 2 ? "Not suitable" : null, i % 2 ? "listener@gmail.com / 9830147265" : "");

  // settings and the remaining tables
  await db.run("UPDATE random_settings SET enabled = 0, paused = 1, timezone = ?, allowed_from = ?, allowed_to = ?, min_gap_minutes = ?, max_gap_minutes = ?, last_skip_reason = ?, updated_by = ?, updated_at = ? WHERE id = 1", "Asia/Kolkata", "10:15", "18:45", 20, 40, "paused", "Priya Sen", at(700));
  await db.run("INSERT INTO random_categories (category, enabled, destination) VALUES (?,?,?)", "Safety", 1, "PA_ONLY");
  await db.run("INSERT INTO destination_presets (name, destination, created_by, created_at) VALUES (?,?,?,?)", "Campus and web", "BOTH", "Priya Sen", at(701));
  await db.run("INSERT INTO pronunciations (word, spoken, created_by, created_at) VALUES (?,?,?,?)", "iLEAD", "eye lead", "Priya Sen", at(702));
  await db.run("INSERT INTO random_quiet_dates (date, note, created_by, created_at) VALUES (?,?,?,?)", "2027-01-26", "Republic Day", "Priya Sen", at(703));
  await db.run("INSERT INTO random_event_days (date, announcement_id, created_by, created_at) VALUES (?,?,?,?)", "2027-02-14", clips[1], "Priya Sen", at(704));
  await db.run("UPDATE emergency_settings SET enabled = 1, announcement_id = ?, updated_by = ?, updated_at = ? WHERE id = 1", clips[0], "Priya Sen", at(705));
  await db.run("INSERT INTO emergency_events (announcement_id, title, started_by, started_at, mode, state, ended_at, ended_by, result) VALUES (?,?,?,?,?,?,?,?,?)", clips[0], "Clip 0", "Priya Sen", at(706), "simulated", "stopped", at(707), "Priya Sen", "Stopped by hand");
  await db.run("INSERT INTO worker_lease (name, holder, expires_at, beat_at) VALUES (?,?,?,?)", "old-release", "host:1", 1_700_000_015_000, 1_700_000_000_000);
  await db.run("INSERT INTO rate_hits (bucket, ts) VALUES (?,?)", "old-bucket", Date.now());
  await db.run("INSERT INTO login_failures (subject, failures, locked_until, last_at) VALUES (?,?,?,?)", "someone-else", 2, 0, Date.now());
  await db.run("INSERT INTO revoked_sessions (jti, expires_at) VALUES (?,?)", "old-jti", Date.now() + 86_400_000);
  await closeDb();
}

const port = 5500 + Math.floor(Math.random() * 300), base = `http://127.0.0.1:${port}`;

async function start() {
  const log = path.join(tmp, "next.log");
  server = spawn(path.join(CR, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: CR, env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "external", WEBSITE_READ_TOKEN: RD, WEBSITE_REQUESTS_TOKEN: "" }, detached: true, stdio: ["ignore", fs.openSync(log, "a"), fs.openSync(log, "a")] });
  let last = "";
  for (let i = 0; i < 100; i++) {
    try { const h = await fetch(base + "/api/health"); if (h.status === 200) return; last = `health ${h.status} ${await h.text()}`; } catch (e) { last = `fetch failed: ${(e as any).cause?.code ?? (e as Error).message}`; }
    if (server.exitCode !== null || server.signalCode !== null) break;
    await sleep(300);
  }
  throw new Error(`server did not start (${last}; exit ${server.exitCode}, signal ${server.signalCode}):\n` + fs.readFileSync(log, "utf8").slice(-1500));
}

async function stop() {
  const s = server; if (!s) return;
  const gone = new Promise((r) => (s.exitCode !== null || s.signalCode !== null ? r(null) : s.once("exit", r)));
  try { process.kill(-s.pid!, "SIGTERM"); } catch { /* gone */ }
  const force = setTimeout(() => { try { process.kill(-s.pid!, "SIGKILL"); } catch { /* gone */ } }, 5000); // this server only
  await gone; clearTimeout(force); await sleep(300); server = null;
}

function ops(script: "backup" | "restore", args: string[]) {
  return spawnSync(process.execPath, [path.join(CR, "scripts/ops", `${script}.mjs`), ...args], { cwd: CR, env: process.env, encoding: "utf8" });
}

/** Login as each old user and add pictures to old RJ, show and podcast rows. Changes the database (that is the point). */
async function useUpgraded(kind: "sqlite" | "postgres", url: string, label: string) {
  const login = async (username: string, password: string) => fetch(base + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ username, password }) });
  const cookies: Record<string, string> = {};
  for (const u of ["upg-admin", "upg-operator", "upg-rj"]) {
    const r = await login(u, PW);
    cookies[u] = (r.headers.get("set-cookie") ?? "").split(";")[0];
    ok(r.status === 200 && cookies[u].startsWith("cr_session="), `${label}: ${u} signs in with the password from before the upgrade`);
  }
  ok((await login("upg-admin", "wrong-password-123")).status === 401, `${label}: a wrong password is still refused`);

  const before = await snapshot(kind, url);
  const png = Buffer.alloc(33); Buffer.from("89504e470d0a1a0a", "hex").copy(png); png.writeUInt32BE(13, 8); png.write("IHDR", 12); png.writeUInt32BE(16, 16); png.writeUInt32BE(16, 20);
  for (const k of CONTENT) {
    const old = before[k].find((r) => r.status === "published")!;
    const send = (cookie: string) => { const fd = new FormData(); fd.set("file", new Blob([new Uint8Array(png)]), "face.png"); return fetch(`${base}/api/admin/content/${k}/${old.id}/image`, { method: "POST", headers: { cookie, origin: base }, body: fd }); };
    ok((await send(cookies["upg-operator"])).status === 403, `${label}: an operator still cannot upload to ${k}`);
    const r = await send(cookies["upg-admin"]);
    const name: string = (await r.json().catch(() => null))?.item?.image ?? "";
    ok(r.status === 201 && /^[0-9a-f]{32}\.png$/.test(name) && fs.existsSync(path.join(data, "images", name)), `${label}: picture upload works on an old ${k} row`);
    const served = await fetch(`${base}/api/website/images/${name}`, { headers: { authorization: `Bearer ${RD}` } });
    ok(served.status === 200 && Buffer.from(await served.arrayBuffer()).equals(png), `${label}: that ${k} picture is served to the website`);
    const row = (await snapshot(kind, url))[k].find((x) => x.id === old.id)!;
    const rest = ({ image: _i, updated_at: _u, ...x }: Row) => JSON.stringify(x);
    ok(row.image === name && rest(row) === rest(old), `${label}: only the picture (and updated_at) changed on that ${k} row`);
  }
  const added = (await snapshot(kind, url)).activity_log.filter((l) => l.action === "content_image");
  ok(added.length === CONTENT.length, `${label}: each upload is in the audit log (${added.length})`);
}

/** Start twice; compare with the old data; then use the app. */
async function upgradeAndCheck(kind: "sqlite" | "postgres", url: string, old: Snapshot, pending: string[], label: string) {
  await start(); await stop();
  const first = await snapshot(kind, url);
  const applied = first.schema_migrations.map((r) => r.version as string).filter((v) => !old.schema_migrations.some((r) => r.version === v)).sort();
  ok(JSON.stringify(applied) === JSON.stringify(pending), `${label}: the first start applied exactly ${pending.join(", ")}`);
  ok(old.schema_migrations.every((r) => first.schema_migrations.some((x) => JSON.stringify(x) === JSON.stringify(r))), `${label}: the records of 001-011 are untouched`);
  ok(JSON.stringify(Object.keys(first)) === JSON.stringify(Object.keys(old)), `${label}: same ${Object.keys(old).length} tables as before`);
  for (const k of CONTENT) ok(first[k].length === old[k].length && first[k].every((r) => r.image === ""), `${label}: ${k} has the new image column, empty on all ${old[k].length} old rows`);
  const stripped: Snapshot = { ...first, schema_migrations: old.schema_migrations };
  for (const k of CONTENT) stripped[k] = first[k].map(({ image: _i, ...r }) => r);
  ok(first.users.every((r) => Number(r.can_mic) === 0), `${label}: users has the new can_mic column, off for every old user`);
  stripped.users = first.users.map(({ can_mic: _m, ...r }) => r);
  const diff = differences(old, stripped);
  const rows = Object.entries(old).filter(([t]) => t !== "schema_migrations").reduce((s, [, r]) => s + r.length, 0);
  ok(diff.length === 0, `${label}: row counts and contents unchanged in every table (${rows} rows)${diff.length ? " DIFFERENT: " + diff.join(", ") : ""}`);

  await start();
  const second = await snapshot(kind, url);
  const again = differences(first, second);
  ok(again.length === 0, `${label}: a second start changes nothing${again.length ? " DIFFERENT: " + again.join(", ") : ""}`);
  await useUpgraded(kind, url, label);
  await stop();
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const { kind, url } = testDb;
  try {
    const all = fs.readdirSync(path.join(CR, "migrations", kind)).filter((f) => f.endsWith(".sql")).sort();
    const baseline = all.filter((f) => Number(f.slice(0, 3)) <= 11), pending = all.filter((f) => !baseline.includes(f));
    ok(baseline.length === 11 && pending[0] === "012_content_images.sql", `old release = 001-011 (${kind}), to apply: ${pending.join(", ")}`);
    await buildOldDatabase(kind, baseline);
    const old = await snapshot(kind, url);
    ok(old.schema_migrations.length === 11 && CONTENT.every((k) => old[k].every((r) => !("image" in r))), "the old database is at 001-011, with no image column");
    const empty = Object.keys(old).filter((t) => old[t].length === 0);
    ok(empty.length === 0, `every one of the ${Object.keys(old).length} tables holds data${empty.length ? " EMPTY: " + empty.join(", ") : ""}`);
    const audio = () => fs.readdirSync(path.join(data, "audio")).sort().map((f) => `${f}:${crypto.createHash("sha256").update(fs.readFileSync(path.join(data, "audio", f))).digest("hex")}`).join();
    const audioBefore = audio();

    const b = ops("backup", ["--out", backups, "--data-dir", data, "--database-url", url, "--strict"]);
    ok(b.status === 0, `backup of the old database succeeds ${b.status === 0 ? "" : b.stderr}`);
    const made = path.join(backups, fs.readdirSync(backups)[0]);
    ok(differences(old, await snapshot(kind, url)).length === 0, "taking the backup changed nothing");

    await upgradeAndCheck(kind, url, old, pending, "upgrade");
    ok(audio() === audioBefore, "audio files are unchanged by the upgrade");

    const r = ops("restore", [made, "--yes", "--force", "--data-dir", data, "--database-url", url]);
    ok(r.status === 0, `the pre-upgrade backup restores over the upgraded database ${r.status === 0 ? "" : r.stderr}`);
    const restored = await snapshot(kind, url);
    const diff = differences(old, restored);
    ok(diff.length === 0, `restored database equals the old one (001-011, no image column)${diff.length ? " DIFFERENT: " + diff.join(", ") : ""}`);
    ok(audio() === audioBefore, "restored audio equals the old audio");
    ok(fs.readdirSync(path.join(data, "images")).length === 0, "the images folder is empty again (the old release had no pictures)");

    await upgradeAndCheck(kind, url, old, pending, "upgrade after restore");
    console.log(`\nAll ${n} checks passed (${kind})`);
  } finally { await stop(); await testDb.cleanup().catch((e) => console.error("cleanup failed:", e.message)); }
}
main().then(() => process.exit(0), (e) => { console.error(e.message ?? e); killNow(); process.exit(1); });
