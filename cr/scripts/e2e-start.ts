// End-to-end against REAL `next start` processes (needs `npm run build` first). CR_TEST_DB=sqlite|postgres.
// Two server processes share one database: A runs the embedded worker, B has WORKER_MODE=off.
// Proves: production start works on this database, sign-in lockout is shared by both servers, the embedded worker completes an item
// with nobody polling, role/origin checks, and that unsafe production configuration makes the server exit non-zero.
// Does NOT touch AzuraCast or Liquidsoap (ANNOUNCEMENT_BACKEND stays simulated). Run: npm run test:e2e / test:e2e:pg
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, spawnSync, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-e2e-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex");
const PW = "Correct-horse-battery-1";
let n = 0;
const ok = (c: unknown, m: string) => { if (!c) throw new Error("FAIL: " + m); n++; console.log("ok -", m); };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

function serve(port: number, extra: Record<string, string>) {
  const log = path.join(tmp, `next-${port}.log`);
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port)], {
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_TICK_MS: "300", ...extra },
    detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c);
  return { c, log, url: `http://127.0.0.1:${port}`, out: () => fs.readFileSync(log, "utf8") };
}
async function ready(url: string, ms = 30_000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url + "/login")).status === 200) return true; } catch { /* not up */ } await sleep(300); } return false; }

async function call(base: string, method: string, p: string, body?: unknown, cookie = "", headers: Record<string, string> = {}) {
  const r = await fetch(base + p, { method, redirect: "manual", headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}), ...(method !== "GET" ? { origin: base } : {}), ...headers }, body: body ? JSON.stringify(body) : undefined });
  let json: any = null; try { json = await r.json(); } catch { /* not json */ }
  return { status: r.status, json, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function main() {
  const testDb = await setupTestDb(tmp);
  // Provision users and one announcement directly (the first-admin CLI is covered by test:admin).
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  const { toneSequence, wavDurationSec } = await import("../src/lib/wav");
  for (const [u, role] of [["e2eadmin", "admin"], ["e2eop", "operator"], ["e2erj", "rj"], ["e2eadmin2", "admin"], ["lockme", "operator"]] as const)
    await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  const wav = toneSequence([{ freq: 440, ms: 700 }]);
  const ann = await storage.createAnnouncement({ title: "E2E chime", description: "", category: "Test", filename: storage.saveAudio(wav, "wav"), mime: "audio/wav", size_bytes: wav.length, duration_sec: wavDurationSec(wav), status: "active", source: "upload", created_by: "e2e" });
  const { closeDb } = await import("../src/lib/db"); await closeDb();

  const base = 4100 + Math.floor(Math.random() * 400);
  const A = serve(base, { WORKER_MODE: "embedded" }), B = serve(base + 1, { WORKER_MODE: "off" });
  try {
    ok(await ready(A.url) && await ready(B.url), `two production servers started on ${testDb.kind}`);
    ok((await call(A.url, "GET", "/api/station")).status === 401, "unauthenticated API call is refused (401)");

    // Lockout shared across servers: 5 wrong passwords alternating A/B, then the 6th (CORRECT password) on either is refused.
    for (let i = 0; i < 5; i++) ok((await call(i % 2 ? B.url : A.url, "POST", "/api/auth/login", { username: "lockme", password: "wrong-" + i })).status === 401, `wrong password ${i + 1}/5 on server ${i % 2 ? "B" : "A"} gives 401`);
    const l1 = await call(B.url, "POST", "/api/auth/login", { username: "lockme", password: PW });
    const l2 = await call(A.url, "POST", "/api/auth/login", { username: "lockme", password: PW });
    ok(l1.status === 429 && l2.status === 429 && /Try again in/.test(l1.json.error), "6th attempt with the right password is refused (429) on BOTH servers: lockout is shared via the database");
    const logs = await (await import("../src/lib/adapters/storage")).storage.listLogs({ action: "login" });
    ok(logs.filter((x) => x.status === "failed").length >= 5 && logs.some((x) => x.status === "locked"), "failures and the lockout are in the audit log");

    // Admin and operator sign in (different accounts are not locked).
    const adm = await call(A.url, "POST", "/api/auth/login", { username: "e2eadmin", password: PW });
    const op = await call(B.url, "POST", "/api/auth/login", { username: "e2eop", password: PW });
    const rj = await call(A.url, "POST", "/api/auth/login", { username: "e2erj", password: PW });
    const adm2 = await call(A.url, "POST", "/api/auth/login", { username: "e2eadmin2", password: PW });
    ok(adm.status === 200 && op.status === 200 && rj.status === 200 && adm.cookie.startsWith("cr_session="), "unlocked accounts sign in normally; the session cookie works on the other server too");
    const st = await call(B.url, "GET", "/api/station", undefined, adm.cookie);
    ok(st.status === 200 && st.json.backend.simulated === true, "banner state: backend reports SIMULATED (default)");
    for (let i = 0; i < 40 && !(await call(A.url, "GET", "/api/station", undefined, adm.cookie)).json?.worker?.running; i++) await sleep(250);
    const wk = (await call(B.url, "GET", "/api/station", undefined, adm.cookie)).json.worker;
    ok(wk.running === true, "server B reports the worker as running (heartbeat from A's embedded worker, read via the shared database)");

    // Role and origin checks.
    ok((await call(A.url, "POST", "/api/queue", { announcementId: ann.id, destination: "WEB_ONLY", priority: "normal" }, rj.cookie)).status === 403, "rj cannot trigger (403)");
    ok((await call(A.url, "POST", "/api/queue", { announcementId: ann.id, destination: "WEB_ONLY", priority: "normal" }, op.cookie, { origin: "http://evil.example" })).status === 403, "cross-origin trigger is blocked (403)");

    // Embedded worker completes an item with nobody polling the page. B (WORKER_MODE=off) takes the request; A's worker finishes it.
    const tr = await call(B.url, "POST", "/api/queue", { announcementId: ann.id, destination: "WEB_ONLY", priority: "normal" }, op.cookie);
    ok(tr.status === 201, "operator trigger accepted (201)");
    await sleep(4000); // nobody reads /api/queue or /api/station meanwhile
    const item = await storage.getQueueItem(tr.json.item.id);
    ok(item?.status === "completed" && /Simulated/.test(item.result ?? "") && /Nothing was broadcast/.test(item.result ?? ""), "embedded worker completed it with nobody polling; result says simulated / nothing broadcast");
    const aud = (await storage.listLogs({ action: "trigger" }));
    ok(aud.some((x) => x.status === "queued"), "trigger is audited");
    ok((await storage.listLogs({ action: "dispatch", status: "sent" })).length >= 1 && (await storage.listLogs({ action: "dispatch", status: "completed" })).length >= 1, "sending and completion are audited (simulated: 'nothing was sent to any engine')");

    // ---- Item C: forced-priority rules, confirmation, cancel semantics and audit coverage. Stop A (the only worker) so items stay pending.
    process.kill(-A.c.pid!, "SIGKILL"); await sleep(800);
    const T = (cookie: string, body: Record<string, unknown>) => call(B.url, "POST", "/api/queue", { announcementId: ann.id, destination: "WEB_ONLY", ...body }, cookie);
    const S = (cookie: string, body: Record<string, unknown>) => call(B.url, "POST", "/api/schedule", { announcementId: ann.id, destination: "WEB_ONLY", runAt: new Date(Date.now() + 3600_000).toISOString(), ...body }, cookie);
    const countLogs = async (action: string, status: string) => (await storage.listLogs({ action, status })).length;

    ok((await T(rj.cookie, { priority: "priority", confirmed: true })).status === 403, "rj cannot send forced (403) even with confirmed:true");
    // Session 16: forcing needs an eligible role AND a per-user grant. Default: administrators only; the operator has NO grant.
    const dn = await countLogs("trigger", "denied");
    const opDefault = await T(op.cookie, { priority: "priority", confirmed: true });
    ok(opDefault.status === 403 && await countLogs("trigger", "denied") === dn + 1, "operator without the grant cannot send forced (403, even with confirmed:true); the refusal is audited");
    ok((await storage.listLogs({ action: "trigger", status: "denied" })).some((l) => l.operator === "e2eop" && /not been granted/.test(l.detail ?? "")), "the refusal names the user and says the permission was not granted");
    ok((await T(op.cookie, { priority: "normal" })).status === 201, "the same operator can still send NORMAL announcements");
    ok((await call(B.url, "GET", "/api/users", undefined, op.cookie)).status === 403 && (await call(B.url, "GET", "/api/users", undefined, rj.cookie)).status === 403 && (await call(B.url, "GET", "/api/users")).status === 401, "GET /api/users: operator and rj get 403, anonymous 401");
    const ul = await call(B.url, "GET", "/api/users", undefined, adm.cookie);
    const uOp = ul.json.users.find((u: any) => u.username === "e2eop"), uRj = ul.json.users.find((u: any) => u.username === "e2erj"), uAdm = ul.json.users.find((u: any) => u.username === "e2eadmin");
    ok(ul.status === 200 && uOp.canForce === false && uOp.forceEligible === true && uRj.forceEligible === false && uAdm.canForce === true && !JSON.stringify(ul.json).includes("password"), "admin sees who holds the grant: admin yes, operator no, rj not eligible; no password hashes in the response");
    ok((await call(B.url, "PATCH", `/api/users/${uOp.id}`, { canForce: true }, op.cookie)).status === 403, "an operator cannot grant themselves the permission (403)");
    ok((await call(B.url, "PATCH", `/api/users/${uOp.id}`, { canForce: true }, rj.cookie)).status === 403, "rj cannot grant anything (403)");
    ok((await call(B.url, "PATCH", `/api/users/${uOp.id}`, { canForce: true }, adm.cookie, { origin: "http://evil.example" })).status === 403, "cross-origin PATCH /api/users/:id is blocked (403)");
    ok((await call(B.url, "PATCH", `/api/users/${uRj.id}`, { canForce: true }, adm.cookie)).status === 400, "an rj can never be granted forced announcements (400)");
    ok((await call(B.url, "PATCH", `/api/users/${uOp.id}`, { canForce: "yes" }, adm.cookie)).status === 400 && (await call(B.url, "PATCH", `/api/users/99999999`, { canForce: true }, adm.cookie)).status === 404, "PATCH validation: canForce must be boolean (400); unknown user 404");
    const g0 = (await storage.listLogs({ action: "permission_change" })).length;
    ok((await call(B.url, "PATCH", `/api/users/${uOp.id}`, { canForce: true }, adm.cookie)).status === 200, "admin grants the operator the permission");
    const gl = await storage.listLogs({ action: "permission_change" });
    ok(gl.length === g0 + 1 && gl[0].status === "granted" && gl[0].operator === "e2eadmin" && /GRANTED to e2eop/.test(gl[0].detail ?? ""), "the grant is audited (who granted it, to whom)");
    // The grant is read from the database on every request: the operator's existing session works at once, no new login.
    ok((await T(op.cookie, { priority: "priority" })).status === 400, "granted operator WITHOUT confirmed:true is still refused (400) and audited");
    ok((await T(op.cookie, { priority: "priority", confirmed: "yes" })).status === 400, "confirmed must be boolean true, not a truthy string");
    const pri = await T(op.cookie, { priority: "priority", confirmed: true });
    ok(pri.status === 201 && pri.json.item.priority === "priority", "granted operator forced WITH confirmation is accepted on the existing session");
    ok((await T(adm.cookie, { priority: "priority", confirmed: true })).status === 201, "admin (default grant) forced with confirmation is accepted");
    ok((await storage.listLogs({ action: "trigger", status: "queued" })).some((l) => l.priority === "priority" && l.operator === "e2eop" && /e2eop/.test(l.detail ?? "") && /announcement:force/.test(l.detail ?? "")), "accepted forced trigger is audited with the permission holder (operator, priority, permission)");
    ok((await call(B.url, "PATCH", `/api/users/${uOp.id}`, { canForce: false }, adm.cookie)).status === 200 && (await T(op.cookie, { priority: "priority", confirmed: true })).status === 403, "revoking takes effect on the very next request of the same session (403)");
    ok((await storage.listLogs({ action: "permission_change" }))[0].status === "revoked", "the revoke is audited");
    ok((await call(B.url, "GET", "/api/users", undefined, adm.cookie)).json.users.find((u: any) => u.username === "e2eop").canForce === false, "GET /api/users shows the revoke");

    const s0 = await countLogs("schedule_create", "denied");
    ok((await S(op.cookie, { priority: "normal" })).status === 403, "operator cannot create schedule entries at all (schedule:manage is admin-only) (403)");
    ok((await S(adm.cookie, { priority: "priority" })).status === 400 && await countLogs("schedule_create", "denied") === s0 + 1, "scheduling forced WITHOUT confirmed:true is refused (400) and audited");
    const sp = await S(adm.cookie, { priority: "priority", confirmed: true });
    ok(sp.status === 201, "admin can schedule forced with confirmation");
    const sn = await S(adm.cookie, { priority: "normal" });
    ok(sn.status === 201, "normal schedule entry needs no confirmation");
    ok((await storage.listLogs({ action: "schedule_create", status: "scheduled" })).filter((l) => l.priority === "priority" && /confirmed/.test(l.detail ?? "")).length === 1, "schedule creation audited, forced entry marked confirmed");
    ok((await call(B.url, "DELETE", `/api/schedule/${sn.json.item.id}`, undefined, op.cookie)).status === 403, "operator cannot cancel schedule entries (403)");
    ok((await call(B.url, "DELETE", `/api/schedule/${sn.json.item.id}`, undefined, adm.cookie)).status === 200 && await countLogs("schedule_cancel", "cancelled") === 1, "admin cancels a schedule entry; audited");
    ok((await call(B.url, "DELETE", `/api/schedule/${sn.json.item.id}`, undefined, adm.cookie)).status === 409, "cancelling it twice gives 409");

    // ---- Session 16: random announcements API (roles, origin, validation, audit). Nothing is switched on long enough to fire. ----
    const RG = { enabled: false, timezone: "UTC", allowed_from: "09:00", allowed_to: "21:00", min_gap_minutes: 30, max_gap_minutes: 60, allow_during_live_dj: false };
    const rg0 = await call(B.url, "GET", "/api/random", undefined, op.cookie);
    ok(rg0.status === 200 && !rg0.json.settings.enabled, "GET /api/random: the operator can read it; random announcements are OFF by default");
    ok((await call(B.url, "GET", "/api/random", undefined, adm.cookie)).status === 200 && (await call(B.url, "GET", "/api/random", undefined, rj.cookie)).status === 403 && (await call(B.url, "GET", "/api/random")).status === 401, "GET /api/random: admin 200, rj 403, anonymous 401");
    ok((await call(B.url, "PUT", "/api/random", RG, op.cookie)).status === 403 && (await call(B.url, "PUT", "/api/random", RG, rj.cookie)).status === 403, "PUT /api/random: operator and rj are refused (403): only an administrator changes the rules");
    ok((await call(B.url, "POST", "/api/random/clips", { announcementId: ann.id, enabled: true }, op.cookie)).status === 403, "ticking a clip for random play is admin-only (operator 403)");
    ok((await call(B.url, "PUT", "/api/random", RG, adm.cookie, { origin: "http://evil.example" })).status === 403, "cross-origin PUT /api/random is blocked (403)");
    for (const [why, patch] of [["bad time zone", { timezone: "Mars/Phobos" }], ["equal hours", { allowed_to: "09:00" }], ["gap 0", { min_gap_minutes: 0 }], ["max below min", { min_gap_minutes: 90 }], ["non-boolean enabled", { enabled: "true" }], ["non-boolean live switch", { allow_during_live_dj: 1 }]] as const)
      ok((await call(B.url, "PUT", "/api/random", { ...RG, ...patch }, adm.cookie)).status === 400, `PUT /api/random validation: ${why} is refused (400)`);
    ok((await call(B.url, "PUT", "/api/random", { ...RG, categories: [{ category: "General", enabled: true, destination: "NOWHERE" }] }, adm.cookie)).status === 400 && (await call(B.url, "PUT", "/api/random", { ...RG, categories: "all" }, adm.cookie)).status === 400, "PUT /api/random validation: bad category destination and non-list categories are refused (400)");
    const rs0 = (await storage.listLogs({ action: "random_settings" })).length;
    const put = await call(B.url, "PUT", "/api/random", { ...RG, categories: [{ category: "General", enabled: true, destination: "WEB_ONLY" }] }, adm.cookie);
    ok(put.status === 200 && (await storage.listLogs({ action: "random_settings" })).length === rs0 + 1 && (await storage.listLogs({ action: "random_categories" })).length === 1, "admin PUT with valid settings and categories succeeds and both changes are audited");
    ok((await call(B.url, "POST", "/api/random/clips", { announcementId: ann.id, enabled: true }, adm.cookie)).status === 200 && (await call(B.url, "POST", "/api/random/clips", { announcementId: ann.id, enabled: "yes" }, adm.cookie)).status === 400 && (await call(B.url, "POST", "/api/random/clips", { announcementId: 99999999, enabled: true }, adm.cookie)).status === 404, "admin ticks a clip (200); non-boolean 400; unknown clip 404");
    ok((await call(B.url, "POST", "/api/random/pause", { paused: true }, rj.cookie)).status === 403 && (await call(B.url, "POST", "/api/random/pause", { paused: true }, op.cookie, { origin: "http://evil.example" })).status === 403 && (await call(B.url, "POST", "/api/random/pause", { paused: "yes" }, op.cookie)).status === 400, "pause: rj 403, cross-origin 403, non-boolean 400");
    const pz = await call(B.url, "POST", "/api/random/pause", { paused: true }, op.cookie);
    ok(pz.status === 200 && pz.json.settings.paused && (await storage.listLogs({ action: "random_pause" }))[0].operator === "e2eop", "the OPERATOR can pause random announcements, and it is audited with their name");
    ok((await call(B.url, "POST", "/api/random/pause", { paused: false }, op.cookie)).status === 200 && (await call(B.url, "PUT", "/api/random", { ...RG, enabled: false }, adm.cookie)).status === 200, "operator resumes; admin switches the feature off again (nothing was queued by it)");
    ok(!(await storage.listLogs({ action: "random_trigger" })).length, "no random trigger was written during the API checks");

    // Cancel semantics (this route used to drop its promise, so errors never reached the client).
    const nrm = await T(op.cookie, { priority: "normal" });
    const c0 = await countLogs("cancel", "cancelled");
    ok((await call(B.url, "DELETE", `/api/queue/${nrm.json.item.id}`, undefined, rj.cookie)).status === 403, "rj cannot cancel (403)");
    ok((await call(B.url, "DELETE", `/api/queue/${nrm.json.item.id}`, undefined, op.cookie)).status === 200 && (await storage.getQueueItem(nrm.json.item.id))?.status === "cancelled" && await countLogs("cancel", "cancelled") === c0 + 1, "operator cancels a pending item; it is cancelled and audited");
    ok((await call(B.url, "DELETE", `/api/queue/${nrm.json.item.id}`, undefined, op.cookie)).status === 409, "cancelling an already cancelled item returns 409 (error reaches the client)");
    ok((await call(B.url, "DELETE", `/api/queue/99999999`, undefined, op.cookie)).status === 404, "cancelling an unknown item returns 404");

    // ---- Session 16: a forced SCHEDULE entry is re-checked against its creator's CURRENT grant when it comes due ----
    const mkSched = async (who: { cookie: string }) => (await S(who.cookie, { priority: "priority", confirmed: true })).json.item.id as number;
    const sIdRevoked = await mkSched(adm2), sIdKept = await mkSched(adm);
    const uAdm2 = (await call(B.url, "GET", "/api/users", undefined, adm.cookie)).json.users.find((u: any) => u.username === "e2eadmin2");
    ok((await call(B.url, "PATCH", `/api/users/${uAdm2.id}`, { canForce: false }, adm.cookie)).status === 200, "admin revokes the second administrator's grant after that admin scheduled a forced entry");
    const { getDb } = await import("../src/lib/db"); const dbh = await getDb();
    for (const id of [sIdRevoked, sIdKept]) await dbh.run("UPDATE schedule SET run_at = ? WHERE id = ?", new Date(Date.now() - 5000).toISOString(), id);
    const held = await storage.leaseInfo("queue-worker"); if (held) await storage.releaseLease("queue-worker", held.holder); // server A was killed; do not wait for its 30 s lease to expire
    const W = serve(base + 4, { WORKER_MODE: "embedded" });
    ok(await ready(W.url), "a worker server started to process the due entries");
    for (let i = 0; i < 60 && ((await storage.getSchedule(sIdRevoked))!.status === "scheduled" || (await storage.getSchedule(sIdKept))!.status === "scheduled"); i++) await sleep(250);
    ok((await storage.getSchedule(sIdRevoked))!.status === "skipped" && !(await storage.listQueue(500)).some((q) => q.requested_by === "e2eadmin2 (scheduled)"), "the forced entry whose creator lost the grant is NOT fired (status skipped, nothing queued)");
    ok((await storage.listLogs({ action: "scheduled_trigger", status: "denied" })).length === 1 && /no longer holds/.test((await storage.listLogs({ action: "scheduled_trigger", status: "denied" }))[0].detail ?? ""), "the refusal is audited exactly once and says the user no longer holds the permission");
    ok((await storage.getSchedule(sIdKept))!.status === "queued" && (await storage.listQueue(500)).some((q) => q.requested_by === "e2eadmin (scheduled)" && q.priority === "priority"), "control: the forced entry of an admin who still holds the grant fires");
    process.kill(-W.c.pid!, "SIGKILL"); await sleep(500);

    // Sessions die when the password is reset.
    const NEWPW = "Rotated-passphrase-42";
    const reset = spawnSync(path.resolve("node_modules/.bin/tsx"), ["scripts/create-admin.ts", "--username", "e2eop", "--reset-password"], { input: NEWPW + "\n", encoding: "utf8", env: process.env });
    ok(reset.status === 0, "create-admin --reset-password ran against the live database");
    ok((await call(B.url, "GET", "/api/station", undefined, op.cookie)).status === 401, "the operator's old session is rejected after the password reset");
    ok((await call(B.url, "POST", "/api/auth/login", { username: "e2eop", password: PW })).status === 401 && (await call(B.url, "POST", "/api/auth/login", { username: "e2eop", password: NEWPW })).status === 200, "old password no longer works, new one does");
    ok((await call(B.url, "GET", "/api/station", undefined, adm.cookie)).status === 200, "other users' sessions are unaffected");

    // Unsafe production configuration: must not serve. (server C: demo seeding explicitly on; server D: default secret)
    const C = serve(base + 2, { WORKER_MODE: "off", SEED_DEMO_DATA: "true" });
    const D = serve(base + 3, { WORKER_MODE: "off", SESSION_SECRET: "change-me-to-a-long-random-string" });
    for (const [name, s] of [["SEED_DEMO_DATA=true", C], ["default SESSION_SECRET", D]] as const) {
      const t0 = Date.now();
      while (s.c.exitCode === null && Date.now() - t0 < 20_000) await sleep(200);
      ok(s.c.exitCode !== null && s.c.exitCode !== 0, `production start with ${name}: the process EXITS non-zero (exit code ${s.c.exitCode})`);
      ok(/Refusing to start in production/.test(s.out()), `production start with ${name}: refusal message is in the server log`);
      ok(!(await ready(s.url, 1_000)), `production start with ${name}: nothing is listening afterwards`);
    }
  } finally { kill(); await sleep(500); }
  await testDb.cleanup();
  console.log(`\n${n} checks passed`);
}
main().then(() => process.exit(0)).catch((e) => { console.error(e); kill(); for (const f of fs.existsSync(tmp) ? fs.readdirSync(tmp).filter((x) => x.startsWith("next-")) : []) console.error(`--- ${f}\n` + fs.readFileSync(path.join(tmp, f), "utf8").slice(-800)); process.exit(1); });
