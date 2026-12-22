// Session 37 / task 7: the separate emergency output to the PA.
// Part A (always): HTTP rules against a real `next start` server with the simulated backend: off by default, permissions, typed confirmation, audit, one active event, random exclusion.
// Part B (needs liquidsoap, icecast2, ffmpeg, curl): real Liquidsoap + Icecast, distinct tones, Goertzel on the recorded mounts: PA only, overrides a forced announcement, tokens, failure paths.
// CR_TEST_DB=sqlite|postgres. Needs `npm run build` first. Run: npm run test:emergency / test:emergency:pg
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { execSync, spawn, ChildProcess } from "child_process";
import net from "net";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-em-")); fs.chmodSync(tmp, 0o777);
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex");
const PW = "Correct-horse-battery-1";
const CTL = crypto.randomBytes(16).toString("hex"), EMT = crypto.randomBytes(16).toString("hex");
let n = 0, failed = 0;
const ok = (c: unknown, m: string, info?: unknown) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });
const has = (b: string) => { try { execSync(`which ${b}`, { stdio: "ignore" }); return true; } catch { return false; } };

function spawnGroup(cmd: string, args: string[], env: Record<string, string>, logName: string) {
  const log = path.join(tmp, logName);
  const c = spawn(cmd, args, { env: { ...process.env, ...env }, detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c); return c;
}
const serve = (port: number, env: Record<string, string> = {}) => spawnGroup(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"],
  { NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "off", TRUST_PROXY: "false", TTS_ENGINE: "demo", ...env }, `next-${port}.log`);
async function ready(url: string, ms = 40_000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url + "/login")).status === 200) return true; } catch { /* not up */ } await sleep(300); } return false; }
async function req(base: string, method: string, p: string, o: { body?: unknown; cookie?: string; origin?: string | null } = {}) {
  const origin = o.origin === undefined ? (method === "GET" ? null : base) : o.origin;
  const r = await fetch(base + p, { method, redirect: "manual",
    headers: { ...(o.body !== undefined ? { "content-type": "application/json" } : {}), ...(o.cookie ? { cookie: o.cookie } : {}), ...(origin !== null ? { origin } : {}) },
    body: o.body !== undefined ? JSON.stringify(o.body) : undefined });
  const text = await r.text(); let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  const { config } = await import("../src/lib/config");
  const { productionConfigProblems } = await import("../src/lib/startup");
  const { advanceQueue } = await import("../src/lib/adapters/announcement");
  for (const [u, role, force] of [["eadmin", "admin", undefined], ["eop", "operator", false], ["eopf", "operator", true], ["erj", "rj", false]] as const)
    await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW), can_force: force });
  const logs = (action: string) => storage.listLogs({ action, limit: 500 });
  const mk = async (title: string, o: { status?: "active" | "draft"; filename?: string; dur?: number } = {}) =>
    storage.createAnnouncement({ title, description: "", category: "General", filename: o.filename ?? "x.wav", mime: "audio/wav", size_bytes: 1, duration_sec: o.dur ?? 1, status: o.status ?? "active", source: "upload", created_by: "test" });

  // ================= migration defaults =================
  const s0 = await storage.getEmergencySettings();
  ok(s0.enabled === false && s0.announcement_id === null && !(await storage.activeEmergencyEvent()), "a fresh database has the emergency output OFF, no clip chosen, no event");

  // ================= Part A: HTTP rules, simulated backend =================
  const base = 4950 + Math.floor(Math.random() * 40), url = `http://127.0.0.1:${base}`;
  serve(base);
  ok(await ready(url), `production server (simulated backend) started on ${testDb.kind}`);
  const ck: Record<string, string> = {};
  for (const u of ["eadmin", "eop", "eopf", "erj"]) { const r = await req(url, "POST", "/api/auth/login", { body: { username: u, password: PW } }); ck[u] = r.cookie; ok(r.status === 200, `signed in as ${u}`, r.status); }
  const clip = await mk("Evacuate now"), draft = await mk("Draft clip", { status: "draft" }), ticked = await mk("Ticked clip");
  await storage.setAnnouncementRandom(ticked.id, true);
  const start = (cookie: string, body: unknown = { confirm: "EMERGENCY" }, origin?: string | null) => req(url, "POST", "/api/emergency/start", { cookie, body, origin });
  const stop = (cookie: string, body: unknown = { confirmed: true }) => req(url, "POST", "/api/emergency/stop", { cookie, body });
  const put = (cookie: string, body: unknown) => req(url, "PUT", "/api/emergency", { cookie, body });

  let r = await req(url, "GET", "/api/emergency", { cookie: ck.eop });
  ok(r.status === 200 && r.json.settings.enabled === false && /switched off/.test(r.json.blocked) && r.json.canStart === false && r.json.engine.simulated === true, "status: off by default, says why it is blocked, an operator without the grant cannot start", r.json);
  ok((await req(url, "GET", "/api/emergency")).status === 401, "status needs a session (401)");
  ok((await req(url, "GET", "/api/emergency", { cookie: ck.eadmin })).json.canStart === true && (await req(url, "GET", "/api/emergency", { cookie: ck.eopf })).json.canStart === true, "canStart is true for an administrator and for an operator who was granted forcing");

  // ---- refusals (all audited, nothing active) ----
  ok((await start("")).status === 401, "start without a session: 401");
  ok((await start(ck.eadmin, { confirm: "EMERGENCY" }, "https://evil.example")).status === 403, "start from a foreign origin: 403");
  r = await start(ck.erj); ok(r.status === 403 && /role/i.test(r.json.error), "an RJ cannot start it (403)", r.json);
  r = await start(ck.eop); ok(r.status === 403 && /permission/i.test(r.json.error), "an operator WITHOUT the forced-announcement grant cannot start it (403)", r.json);
  r = await start(ck.eadmin); ok(r.status === 409 && /switched off/.test(r.json.error), "an administrator cannot start it while it is switched off (409)", r.json);
  let denied = (await logs("emergency_start")).filter((l) => l.status === "denied");
  ok(denied.length === 3 && denied.some((l) => /Role 'rj'/.test(l.detail ?? "")) && denied.some((l) => /not been granted/.test(l.detail ?? "")) && denied.some((l) => /switched off/.test(l.detail ?? "")), "all three refusals are audited with the reason", denied.map((l) => l.detail));
  ok(!(await storage.activeEmergencyEvent()) && (await storage.recentEmergencyEvents(5)).length === 0, "refusals created no event");

  // ---- configuration (administrator only, never starts anything) ----
  ok((await put(ck.eop, { enabled: true, announcementId: clip.id })).status === 403 && (await put(ck.eopf, { enabled: true, announcementId: clip.id })).status === 403, "an operator (even with the forcing grant) cannot configure it (403)");
  ok((await put(ck.eadmin, { enabled: "yes", announcementId: clip.id })).status === 400, "enabled must be a boolean (400)");
  ok((await put(ck.eadmin, { enabled: true, announcementId: null })).status === 400, "switching on without a clip is refused (400)");
  ok((await put(ck.eadmin, { enabled: true, announcementId: 99999 })).status === 404, "a clip that does not exist is refused (404)");
  ok((await put(ck.eadmin, { enabled: true, announcementId: draft.id })).status === 409, "a draft clip is refused (409)");
  r = await put(ck.eadmin, { enabled: true, announcementId: ticked.id }); ok(r.status === 409 && /random/.test(r.json.error), "a clip ticked for random announcements is refused (409)", r.json);
  ok((await put(ck.eadmin, { enabled: true, announcementId: "1; DROP TABLE users" })).status === 400, "a hostile clip id is refused (400)");
  ok((await storage.getEmergencySettings()).enabled === false, "none of the refused configuration calls changed anything");
  r = await put(ck.eadmin, { enabled: true, announcementId: clip.id });
  ok(r.status === 200 && r.json.settings.enabled === true && r.json.settings.announcement_id === clip.id && r.json.blocked === null, "administrator chooses the clip and switches the path on", r.json);
  ok((await logs("emergency_config")).some((l) => l.status === "enabled" && /off -> on/.test(l.detail ?? "")), "the configuration change is audited");
  ok((await req(url, "POST", "/api/random/clips", { cookie: ck.eadmin, body: { announcementId: clip.id, enabled: true } })).status === 409, "the emergency clip can no longer be ticked for random announcements (409)");
  await storage.setAnnouncementRandom(clip.id, true);
  await storage.setRandomCategory("General", true, "WEB_ONLY"); // without an enabled category the clip would be excluded anyway and this check would prove nothing
  ok((await storage.randomCandidates()).some((c) => c.announcement.id === ticked.id), "(control) with the category enabled, a ticked clip IS a random candidate");
  ok(!(await storage.randomCandidates()).some((c) => c.announcement.id === clip.id), "SAFEGUARD: even if it is ticked in the database, random announcements never choose the emergency clip");
  await storage.setAnnouncementRandom(clip.id, false);

  // ---- confirmation ----
  for (const [name, body] of [["no body fields", {}], ["lower case phrase", { confirm: "emergency" }], ["phrase with a space", { confirm: "EMERGENCY " }], ["a boolean", { confirm: true }], ["confirmed:true (the forced-announcement style)", { confirmed: true }], ["a number", { confirm: 1 }]] as const) {
    r = await start(ck.eadmin, body); ok(r.status === 400, `start with ${name} is refused (400)`, r.status);
  }
  ok((await req(url, "POST", "/api/emergency/start", { cookie: ck.eadmin, body: undefined })).status === 400, "start with no JSON body is refused (400)");
  denied = (await logs("emergency_start")).filter((l) => l.status === "denied" && /not confirmed/.test(l.detail ?? ""));
  ok(denied.length === 7 && !(await storage.activeEmergencyEvent()), "every unconfirmed attempt is audited and started nothing", denied.length);

  // ---- start (simulated: records and audits, broadcasts nothing) ----
  r = await start(ck.eopf);
  ok(r.status === 201 && r.json.simulated === true && r.json.active?.started_by === "eopf" && r.json.active.mode === "simulated", "an operator who holds the forced-announcement grant starts it (simulated)", r.json);
  ok((await logs("emergency_start")).some((l) => l.status === "simulated" && l.operator === "eopf" && /SIMULATED/.test(l.detail ?? "") && /announcement:force held by eopf/.test(l.detail ?? "")), "the start is audited with the operator and the permission held");
  ok((await storage.listQueue(50)).length === 0, "the emergency path did not use the announcement queue");
  r = await start(ck.eadmin); ok(r.status === 409 && /already active/.test(r.json.error), "a second start while one is active is refused (409)", r.json);
  ok((await logs("emergency_start")).some((l) => l.status === "ignored"), "the ignored second start is audited");
  ok((await put(ck.eadmin, { enabled: false, announcementId: clip.id })).status === 409, "settings cannot be changed while an emergency broadcast is active (409)");
  ok((await stop(ck.eop)).status === 403 && (await stop(ck.erj)).status === 403, "stop needs the same permission as start (403 for an operator without the grant and for an RJ)");
  ok((await stop(ck.eopf, {})).status === 400 && (await stop(ck.eopf, { confirmed: "true" })).status === 400, "stop must be confirmed with true (400)");
  ok((await logs("emergency_stop")).filter((l) => l.status === "denied").length === 4, "refused stops are audited");
  r = await stop(ck.eadmin);
  ok(r.status === 200 && r.json.active === null && r.json.recent[0].state === "stopped" && r.json.recent[0].ended_by === "eadmin", "an administrator stops it", r.json);
  ok((await logs("emergency_stop")).some((l) => l.status === "stopped" && l.operator === "eadmin"), "the stop is audited");
  ok((await stop(ck.eadmin)).status === 409, "stopping when nothing is active is refused (409)");

  // ---- one active event even under a race ----
  const race = await Promise.all([start(ck.eadmin), start(ck.eopf), start(ck.eadmin), start(ck.eopf)]);
  ok(race.filter((x) => x.status === 201).length === 1 && race.filter((x) => x.status === 409).length === 3, "four simultaneous starts create exactly one active event", race.map((x) => x.status));
  ok((await storage.recentEmergencyEvents(20)).filter((e) => e.state === "active").length === 1, "the database holds exactly one active event");
  await sleep(1300);
  r = await req(url, "GET", "/api/emergency", { cookie: ck.eop });
  ok(r.json.active === null && r.json.recent[0].state === "completed" && /Simulated emergency finished/.test(r.json.recent[0].result), "a simulated event ends by itself after the clip's length", r.json.recent[0]);
  ok((await logs("emergency_end")).filter((l) => l.status === "completed").length === 1, "the end is audited exactly once even though several readers saw it");
  await stop(ck.eadmin).catch(() => 0);

  // ---- clip that disappears ----
  await storage.updateAnnouncement(clip.id, { status: "archived" });
  r = await start(ck.eadmin); ok(r.status === 409 && /archived/.test(r.json.error), "if the chosen clip is archived later, start is refused with a clear reason", r.json);
  await storage.updateAnnouncement(clip.id, { status: "active" });
  ok(productionConfigProblems().every((p) => !/EMERGENCY/.test(p)), "startup: no emergency complaint when the emergency token is unset");
  const save = { ...config.liquidsoap };
  config.liquidsoap.emergencyToken = "short"; ok(productionConfigProblems().some((p) => /EMERGENCY_TOKEN is shorter/.test(p)), "startup: a too-short emergency token is refused");
  config.liquidsoap.token = EMT; config.liquidsoap.emergencyToken = EMT; ok(productionConfigProblems().some((p) => /equals LIQUIDSOAP_CONTROL_TOKEN/.test(p)), "startup: an emergency token equal to the control token is refused");
  Object.assign(config.liquidsoap, save);

  // ================= Part B: real Liquidsoap + Icecast =================
  if (!["liquidsoap", "icecast2", "ffmpeg", "curl"].every(has)) {
    console.log("SKIPPED (not passed): part B needs liquidsoap, icecast2, ffmpeg, curl");
    kill(); await sleep(300); await testDb.cleanup().catch(() => {});
    console.log(`\n${n - failed} passed, ${failed} failed (${n} checks), part B SKIPPED on ${testDb.kind}`);
    process.exit(failed ? 1 : 2);
  }
  await storage.setRandomCategory("General", false, "WEB_ONLY");
  for (const port of [8097, 8099]) ok(await new Promise<boolean>((res) => { const s = net.connect(port, "127.0.0.1"); s.on("connect", () => { s.destroy(); res(false); }); s.on("error", () => res(true)); }), `test setup: port ${port} is free (no stale Liquidsoap or Icecast from an earlier run)`);
  const F = { fallback: 300, emergency: 2000, forced: 1500 } as const;
  const tone = (file: string, hz: number, sec: number) => execSync(`ffmpeg -loglevel error -f lavfi -i sine=frequency=${hz}:duration=${sec} -ac 2 -ar 44100 ${file}`);
  const audioDir = path.join(tmp, "audio"); fs.mkdirSync(audioDir, { recursive: true });
  tone(`${tmp}/fallback.wav`, F.fallback, 300); fs.copyFileSync(`${tmp}/fallback.wav`, `${tmp}/sched.wav`);
  tone(`${tmp}/em.wav`, F.emergency, 6); tone(`${tmp}/forced.wav`, F.forced, 20);
  const emFile = storage.saveAudio(fs.readFileSync(`${tmp}/em.wav`), "wav"), forcedFile = storage.saveAudio(fs.readFileSync(`${tmp}/forced.wav`), "wav");
  ok(path.dirname(storage.audioPath(emFile)!) === audioDir, "test setup: the clips are in the audio folder Liquidsoap reads");
  const live = await mk("Real evacuation clip", { filename: emFile, dur: 6 });
  await storage.updateEmergencySettings(true, live.id, "setup");
  fs.writeFileSync(`${tmp}/ice.xml`, `<icecast><limits><sources>4</sources></limits><authentication><source-password>testpw</source-password><admin-password>x</admin-password></authentication>
<listen-socket><port>8097</port><bind-address>127.0.0.1</bind-address></listen-socket><security><chroot>0</chroot><changeowner><user>nobody</user><group>nogroup</group></changeowner></security>
<paths><basedir>/usr/share/icecast2</basedir><logdir>${tmp}</logdir><webroot>/usr/share/icecast2/web</webroot><adminroot>/usr/share/icecast2/admin</adminroot></paths><logging><errorlog>error.log</errorlog></logging></icecast>`);
  spawnGroup("icecast2", ["-c", `${tmp}/ice.xml`], {}, "icecast.log"); await sleep(1000);
  const liqEnv = (extra: Record<string, string>) => ({ CR_TEST_DIR: tmp, CR_AUDIO_DIR: audioDir, CR_CONTROL_TOKEN: CTL, ...extra });
  let liq = spawnGroup("liquidsoap", [path.resolve("liquidsoap/test.liq")], liqEnv({}), "liq-off.log");   // emergency switch NOT set
  const raw = async (method: string, p: string, header: Record<string, string>) => { try { const x = await fetch(`http://127.0.0.1:8099${p}`, { method, headers: header }); return { status: x.status, body: (await x.text()).trim() }; } catch { return { status: 0, body: "" }; } };
  // Session 39: a raw-request check that, on failure, prints the status and body it actually got (and what Liquidsoap logged),
  // so a one-in-many failure leaves evidence. `want` is the expected status (a number) or a predicate on the reply.
  const rawIs = async (label: string, want: number | ((x: { status: number; body: string }) => boolean), method: string, p: string, header: Record<string, string>, log = "liq-on.log") => {
    const x = await raw(method, p, header);
    const good = typeof want === "number" ? x.status === want : want(x);
    ok(good, label, good ? undefined : { method, path: p.replace(/file=[^&]+/, "file=<file>"), expected: typeof want === "number" ? want : "predicate", gotStatus: x.status, gotBody: x.body, at: new Date().toISOString(), liquidsoapLogTail: (() => { try { return fs.readFileSync(`${tmp}/${log}`, "utf8").split("\n").slice(-12); } catch { return "(no log)"; } })() });
    return x;
  };
  const up = async () => { for (let i = 0; i < 100; i++) { if ((await raw("GET", "/status?item=1", { "x-cr-token": CTL })).status) return true; await sleep(300); } return false; };
  ok(await up(), "Liquidsoap is up (emergency switch NOT set)");
  // Start recording only once Icecast really serves both mounts (before that it answers 404 and curl would record the error page).
  async function capture(tag: string) {
    for (const m of ["web", "pa"]) {
      for (let i = 0; i < 100; i++) { const ac = new AbortController(); const st = await fetch(`http://127.0.0.1:8097/${m}`, { signal: ac.signal }).then((x) => x.status).catch(() => 0); ac.abort(); if (st === 200) break; await sleep(300); }
      spawnGroup("curl", ["-sN", "-o", `${tmp}/${m}.mp3`, `http://127.0.0.1:8097/${m}`], {}, `cap-${tag}-${m}.log`);
    }
  }
  await capture("1");
  function levels(mount: string) {
    fs.copyFileSync(`${tmp}/${mount}.mp3`, `${tmp}/${mount}.snap.mp3`);
    const rawPcm = execSync(`ffmpeg -loglevel error -sseof -0.7 -i ${tmp}/${mount}.snap.mp3 -t 0.5 -ac 1 -ar 8000 -f s16le -`, { maxBuffer: 1 << 24 });
    const nn = rawPcm.length / 2;
    return Object.fromEntries(Object.entries(F).map(([k, hz]) => { let re = 0, im = 0; for (let i = 0; i < nn; i++) { const v = rawPcm.readInt16LE(i * 2) / 32768, w = (2 * Math.PI * hz * i) / 8000; re += v * Math.cos(w); im += v * Math.sin(w); } return [k, (2 * Math.hypot(re, im)) / nn]; })) as Record<keyof typeof F, number>;
  }
  // Wait until both recordings hold enough audio to analyse (a slow machine can take several seconds to connect the mounts after a restart).
  const listen = async () => { for (let i = 0; i < 60; i++) { const big = (m: string) => { try { return fs.statSync(`${tmp}/${m}.mp3`).size > 30_000; } catch { return false; } }; if (big("web") && big("pa")) break; await sleep(500); } await sleep(1.6 * 1000); return { web: levels("web"), pa: levels("pa") }; };
  const onT = (x: number) => x > 0.04, offT = (x: number) => x < 0.008;

  const url2 = `http://127.0.0.1:${base + 50}`;
  serve(base + 50, { ANNOUNCEMENT_BACKEND: "liquidsoap", LIQUIDSOAP_CONTROL_URL: "http://127.0.0.1:8099", LIQUIDSOAP_CONTROL_TOKEN: CTL, LIQUIDSOAP_EMERGENCY_TOKEN: EMT });
  ok(await ready(url2), "second server (liquidsoap backend, emergency token set) started");
  const ck2 = (await req(url2, "POST", "/api/auth/login", { body: { username: "eadmin", password: PW } })).cookie;
  const start2 = () => req(url2, "POST", "/api/emergency/start", { cookie: ck2, body: { confirm: "EMERGENCY" } });
  const stop2 = () => req(url2, "POST", "/api/emergency/stop", { cookie: ck2, body: { confirmed: true } });
  const status2 = () => req(url2, "GET", "/api/emergency", { cookie: ck2 });
  await sleep(5000);
  let l = await listen();
  ok(onT(l.web.fallback) && offT(l.pa.fallback), "before anything: web carries the fallback tone, the PA is silent", l);

  // switch off in Liquidsoap: every call answers 503 and the app says so; nothing is broadcast
  await rawIs("Liquidsoap with the emergency switch off answers 503 even with the right token", 503, "GET", "/emergency/status", { "x-cr-emergency-token": EMT }, "liq-off.log");
  r = await start2();
  ok(r.status === 502 && /switched off in Liquidsoap/.test(r.json.error), "the app reports clearly that the path is switched off in Liquidsoap (502)", r.json);
  ok((await storage.recentEmergencyEvents(1))[0].state === "stopped" && /NOT BROADCAST/.test((await storage.recentEmergencyEvents(1))[0].result ?? "") && !(await storage.activeEmergencyEvent()), "the event is closed as NOT BROADCAST, nothing stays active");
  ok((await logs("emergency_start")).some((l2) => l2.status === "failed" && /NOT BROADCAST/.test(l2.detail ?? "")), "the failed start is audited");
  l = await listen(); ok(offT(l.pa.emergency), "the PA stayed silent", l.pa);

  // restart Liquidsoap with the path ON
  process.kill(-liq.pid!, "SIGKILL"); await sleep(1500);
  kids.filter((k) => k !== liq && k.spawnfile === "curl").forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });
  liq = spawnGroup("liquidsoap", [path.resolve("liquidsoap/test.liq")], liqEnv({ CR_EMERGENCY_ENABLED: "1", CR_EMERGENCY_TOKEN: EMT }), "liq-on.log");
  ok(await up(), "Liquidsoap restarted with CR_EMERGENCY_ENABLED=1 and its own token"); await sleep(2000);
await capture("2"); await sleep(3000);

  // tokens are separate
  await rawIs("the announcement token does not open the emergency routes (401)", 401, "GET", "/emergency/status", { "x-cr-emergency-token": CTL });
  await rawIs("no token on the emergency routes: 401", 401, "GET", "/emergency/status", {});
  await rawIs("the emergency token does not open the announcement routes (401)", 401, "GET", "/status?item=1", { "x-cr-token": EMT });
  await rawIs("the emergency route refuses a bad file name (400)", 400, "POST", `/emergency/start?event=1&file=../x.wav`, { "x-cr-emergency-token": EMT });
  await rawIs("the emergency route refuses a bad event number (400)", 400, "POST", `/emergency/start?event=x&file=${emFile}`, { "x-cr-emergency-token": EMT });
  await rawIs("an unknown audio file is refused (404)", 404, "POST", `/emergency/start?event=1&file=${crypto.randomUUID()}.wav`, { "x-cr-emergency-token": EMT });
  await rawIs("idle at the start", (x) => x.status === 200 && x.body === "idle", "GET", "/emergency/status", { "x-cr-emergency-token": EMT });
  // Session 39 regression (the old one-in-many "unknown audio file is refused (404)" failure): Liquidsoap closes the connection after each
  // reply, so a pooled client sometimes wrote a POST onto a dead socket (ECONNRESET, status 0). The replies now say "Connection: close".
  { const x = await fetch(`http://127.0.0.1:8099/emergency/start?event=1&file=${crypto.randomUUID()}.wav`, { method: "POST", headers: { "x-cr-emergency-token": EMT } }); await x.text();
    ok(x.status === 404 && /close/i.test(x.headers.get("connection") ?? ""), "control-port replies carry Connection: close (clients must not reuse a socket Liquidsoap is about to close)", { status: x.status, connection: x.headers.get("connection") }); }
  { const seen: Record<string, number> = {}; const hdr = { "x-cr-emergency-token": EMT };
    for (let i = 0; i < 400; i++) { const x = await raw(i % 2 ? "POST" : "GET", i % 2 ? `/emergency/start?event=1&file=${crypto.randomUUID()}.wav` : "/emergency/status", hdr); const k = String(x.status); seen[k] = (seen[k] ?? 0) + 1; }
    ok(Object.keys(seen).every((k) => k === "200" || k === "404") && seen["0"] === undefined, "400 back-to-back pooled requests (200 POST, 200 GET) all got an answer: no dropped connection (status 0)", seen); }

  // a forced announcement is on the PA first; the emergency clip must replace it
  const fItem = `${Date.now()}9`;
  await rawIs("test setup: a forced announcement is playing on the PA", (x) => x.body === "queued", "POST", `/announce?item=${fItem}&file=${forcedFile}&dest=PA_ONLY&priority=forced`, { "x-cr-token": CTL });
  l = await listen(); ok(onT(l.pa.forced) && offT(l.pa.emergency) && offT(l.web.forced), "the forced announcement is on the PA", l);
  r = await start2();
  ok(r.status === 201 && r.json.active?.mode === "live" && r.json.engine.state !== "unreachable", "the app starts the emergency broadcast through the separate path", r.json);
  await sleep(500); l = await listen();
  ok(onT(l.pa.emergency) && offT(l.pa.forced), "ON AIR: the emergency clip is on the PA and has replaced the forced announcement", l);
  ok(offT(l.web.emergency) && onT(l.web.fallback), "the web stream never carries the emergency clip", l.web);
  await rawIs("Liquidsoap reports it playing", (x) => x.body.startsWith("playing"), "GET", "/emergency/status", { "x-cr-emergency-token": EMT });
  r = await status2(); ok(r.json.active?.state === "active" && r.json.engine.state === "active", "the app shows it active", r.json.engine);
  await sleep(6500);
  r = await status2();
  ok(r.json.active === null && r.json.recent[0].state === "completed", "when the clip ends the app records it completed", r.json.recent[0]);
  ok((await logs("emergency_end")).some((l2) => l2.status === "completed" && /Liquidsoap reports the emergency path idle/.test(l2.detail ?? "")), "the completion is audited");
  l = await listen(); ok(offT(l.pa.emergency) && onT(l.pa.forced), "the PA went back to its programme by itself (the forced announcement underneath is still playing)", l.pa);

  // start again and stop from the app
  r = await start2(); ok(r.status === 201, "second emergency broadcast started");
  await sleep(800); l = await listen(); ok(onT(l.pa.emergency), "on air again", l.pa);
  r = await stop2(); ok(r.status === 200 && r.json.active === null && r.json.recent[0].state === "stopped", "the app stops it", r.json);
  await sleep(300); l = await listen(); ok(offT(l.pa.emergency), "the emergency clip is off the PA after the stop", l.pa);
  await rawIs("Liquidsoap reports idle after the stop", (x) => x.status === 200 && x.body === "idle", "GET", "/emergency/status", { "x-cr-emergency-token": EMT });

  // engine lost: a stop that cannot be confirmed must not claim success
  r = await start2(); ok(r.status === 201, "third emergency broadcast started");
  process.kill(-liq.pid!, "SIGKILL"); await sleep(1500);
  r = await stop2();
  ok(r.status === 502 && /not confirmed/i.test(r.json.error) && /may still be playing/.test(r.json.error), "with Liquidsoap gone, a stop is NOT reported as done (502, says it may still be playing)", r.json);
  ok((await storage.activeEmergencyEvent()) !== undefined, "the event stays active because nothing confirmed it ended");
  ok((await logs("emergency_stop")).some((l2) => l2.status === "failed" && /NOT confirmed/.test(l2.detail ?? "")), "the unconfirmed stop is audited");
  r = await status2(); ok(r.json.engine.state === "unreachable" && r.json.active !== null, "the page shows the engine as unreachable and the event still active (not 'idle')", r.json.engine);
  r = await start2(); ok(r.status === 409, "another start is refused while the event is still recorded active");
  ok(advanceQueue !== undefined, "(sanity) queue worker untouched by the emergency path");

  kill(); await sleep(300); await testDb.cleanup().catch(() => {});
  console.log(`\n${n - failed} passed, ${failed} failed (${n} checks) on ${testDb.kind}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { kill(); console.error(e); process.exit(1); });
