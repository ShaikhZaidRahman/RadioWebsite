// Part 15 (third attempt): POST/GET /api/announcements/quick against a REAL `next start` server (needs `npm run build`). CR_TEST_DB=sqlite|postgres.
// Covers: permission (rj denied, signed-out refused), forced send needs eligibility + grant + confirmation, audit line "quick_announcement",
// demo TTS accepted (and said to be a tone, not speech), the 429 rate limit, text length limits, destination/priority validation.
// Run: npm run test:quick / test:quick:pg
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-quick-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex");
const PW = "Correct-horse-battery-1";
let n = 0, failed = 0;
const ok = (c: unknown, m: string, info?: unknown) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

function serve(port: number) {
  const log = path.join(tmp, `next-${port}.log`);
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "off", TRUST_PROXY: "false", TTS_ENGINE: "demo", ANNOUNCEMENT_BACKEND: "simulated" },
    detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c);
  return { url: `http://127.0.0.1:${port}`, out: () => fs.readFileSync(log, "utf8") };
}
async function ready(url: string, ms = 40_000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url + "/login")).status === 200) return true; } catch { /* not up */ } await sleep(300); } return false; }
async function req(base: string, method: string, p: string, o: { body?: unknown; raw?: string; cookie?: string; origin?: string | null } = {}) {
  const origin = o.origin === undefined ? (method === "GET" ? null : base) : o.origin;
  const r = await fetch(base + p, { method, redirect: "manual",
    headers: { ...(o.body !== undefined || o.raw !== undefined ? { "content-type": "application/json" } : {}), ...(o.cookie ? { cookie: o.cookie } : {}), ...(origin !== null ? { origin } : {}) },
    body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, headers: r.headers, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  const D = await import("../src/lib/dates");
  // qadmin: administrator (holds the forced grant by default). qop: operator WITHOUT the grant. qop2: operator, granted later. qrj: RJ. qrate: its own admin for the rate-limit run.
  for (const [u, role] of [["qadmin", "admin"], ["qop", "operator"], ["qop2", "operator"], ["qrj", "rj"], ["qrate", "admin"], ["qv1", "operator"], ["qv2", "operator"], ["qv3", "operator"], ["qv4", "operator"]] as const) await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  const logs = (action: string) => storage.listLogs({ action, limit: 500 });

  const base = 4800 + Math.floor(Math.random() * 90);
  const S = serve(base);
  try {
    ok(await ready(S.url), `production server started on ${testDb.kind}`);
    const ck: Record<string, string> = {};
    for (const u of ["qadmin", "qop", "qop2", "qrj", "qrate", "qv1", "qv2", "qv3", "qv4"]) { const r = await req(S.url, "POST", "/api/auth/login", { body: { username: u, password: PW } }); ck[u] = r.cookie; ok(r.status === 200, `signed in as ${u}`, r.status); }
    const quick = (cookie: string | undefined, body: unknown, origin?: string | null) => req(S.url, "POST", "/api/announcements/quick", { body, cookie, origin });
    const clipsNow = async () => (await storage.listAnnouncements(true)).filter((a: any) => a.source === "tts" && /^Quick:/.test(a.title)).length;
    const queueNow = async () => (await storage.listQueue(500)).length;

    // ---------- permission ----------
    let c0 = await clipsNow(), q0 = await queueNow();
    let r = await quick(undefined, { text: "Hello campus", destination: "BOTH" });
    ok(r.status === 401, "signed out: POST is refused with 401", r.status);
    r = await req(S.url, "GET", "/api/announcements/quick");
    ok(r.status === 401, "signed out: GET is refused with 401", r.status);
    r = await quick(ck.qrj, { text: "Hello campus", destination: "BOTH" });
    ok(r.status === 403, "RJ: POST is denied (403)", { status: r.status, body: r.text.slice(0, 120) });
    r = await req(S.url, "GET", "/api/announcements/quick", { cookie: ck.qrj });
    ok(r.status === 403, "RJ: GET is denied (403)", r.status);
    ok((await clipsNow()) === c0 && (await queueNow()) === q0, "RJ and signed-out attempts created no clip and no queue item");
    r = await quick(ck.qop, { text: "Hello campus", destination: "BOTH" }, "https://evil.example");
    ok(r.status === 403 && /Cross-origin/.test(r.json?.error ?? "") && (await queueNow()) === q0 && (await clipsNow()) === c0, "a POST from a foreign Origin is refused (403) and creates nothing", { s: r.status, b: r.text.slice(0, 100) });
    r = await quick(ck.qop, { text: "Hello campus", destination: "BOTH" }, null);
    ok(r.status === 201, "a POST with no Origin header is accepted, as on every other route (guard.sameOrigin: not a browser cross-site request; the session cookie is still required)", r.status);
    ok((await req(S.url, "POST", "/api/announcements/quick", { body: { text: "Hello campus", destination: "BOTH" }, origin: null })).status === 401, "a POST with no Origin and no session cookie is still 401");

    // ---------- GET: honest description of the engine ----------
    r = await req(S.url, "GET", "/api/announcements/quick", { cookie: ck.qop });
    ok(r.status === 200 && r.json?.tts?.available === true && r.json.tts.simulated === true && r.json.maxChars === 500, "GET (operator): demo TTS is available, flagged simulated, maxChars 500", r.json);
    ok(r.json?.duck?.levelPercent === 5 && r.json.duck.fadeDownSec === 1 && r.json.duck.fadeUpSec === 2, "GET: the ducking settings shown are the defaults (5 percent, 1 s down, 2 s up)", r.json?.duck);
    ok(r.json?.liveEngine === false, "GET: liveEngine is false on the simulated backend (the page can say so)", r.json?.liveEngine);
    ok(!/api[_-]?key|token|secret/i.test(r.text), "GET: the answer contains no key, token or secret");

    // ---------- normal send, demo TTS accepted ----------
    const before = (await logs("quick_announcement")).length;
    r = await quick(ck.qop, { text: "  Library closes at five today.  ", destination: "PA_ONLY" });
    ok(r.status === 201 && r.json?.item?.destination === "PA_ONLY" && r.json.item.priority === "normal", "operator: a normal quick announcement is accepted (201) with the chosen destination", { s: r.status, b: r.text.slice(0, 200) });
    ok(r.json?.simulatedSpeech === true, "the answer says the speech is simulated (demo tone, not speech)");
    const clip = (await storage.listAnnouncements(true)).find((a: any) => a.id === r.json?.announcement?.id) as any;
    const today = D.localDate(Date.now(), (await storage.getRandomSettings()).timezone);
    ok(clip && clip.source === "tts" && clip.status === "active" && clip.expires_on === today && /^Quick: Library closes/.test(clip.title) && clip.mime === "audio/wav" && clip.duration_sec > 0,
      "the clip is a library announcement from TTS, active, valid today only, WAV with a duration", clip && { s: clip.source, e: clip.expires_on, t: clip.title });
    const aud = await req(S.url, "GET", `/api/announcements/${clip?.id}/audio`, { cookie: ck.qop });
    ok(aud.status === 200 && /audio\/wav/.test(aud.headers.get("content-type") ?? "") && aud.text.length > 44, "the clip's audio can be fetched as WAV");
    const lines = await logs("quick_announcement");
    const line = lines.find((l: any) => /Library closes at five today/.test(l.detail ?? "")) as any;
    ok(lines.length === before + 1 && line && line.operator === "qop" && line.destination === "PA_ONLY" && line.priority === "normal" && line.status === "success", "audit line quick_announcement: who, destination, priority and success", line);
    ok(/Text: "Library closes at five today\."/.test(line?.detail ?? "") && /demo tone, NOT speech/.test(line?.detail ?? "") && /destination PA_ONLY/.test(line?.detail ?? ""), "the audit detail holds the (trimmed) text, says demo tone NOT speech, and the destination", line?.detail);
    const qi = (await storage.listQueue(50)).find((i: any) => i.id === r.json?.item?.id) as any;
    ok(qi && qi.announcement_id === clip.id && qi.requested_by === "qop", "a queue item exists for that clip, requested by the operator");

    for (const d of ["WEB_ONLY", "BOTH"]) { const x = await quick(ck.qop2, { text: `Note for ${d}`, destination: d }); ok(x.status === 201 && x.json?.item?.destination === d, `destination ${d} is accepted`, x.status); }

    // ---------- forced send ----------
    q0 = await queueNow(); c0 = await clipsNow();
    r = await quick(ck.qop, { text: "Evacuate the hall", destination: "BOTH", priority: "priority", confirmed: true });
    ok(r.status === 403 && /not been granted/.test(r.json?.error ?? ""), "operator WITHOUT the grant: forced is refused (403) even when confirmed", { s: r.status, b: r.text.slice(0, 160) });
    const den = (await logs("trigger")).find((l: any) => l.status === "denied" && /not been granted/.test(l.detail ?? "") && /^Quick: Evacuate/.test(l.announcement_title ?? "")) as any;
    ok(den && den.operator === "qop" && den.priority === "priority", "the refusal is audited (action trigger, status denied, title 'Quick: ...')", den);
    ok((await queueNow()) === q0 && (await clipsNow()) === c0, "a refused forced send made no speech clip and no queue item");
    r = await quick(ck.qadmin, { text: "Evacuate the hall", destination: "BOTH", priority: "priority" });
    ok(r.status === 400 && /must be confirmed/.test(r.json?.error ?? ""), "administrator without confirmation: forced is refused (400, must be confirmed)", { s: r.status, b: r.text.slice(0, 160) });
    r = await quick(ck.qadmin, { text: "Evacuate the hall", destination: "BOTH", priority: "priority", confirmed: "true" });
    ok(r.status === 400, "confirmed must be the boolean true, the string \"true\" is refused", r.status);
    ok((await logs("trigger")).filter((l: any) => l.status === "denied" && /was not confirmed/.test(l.detail ?? "")).length >= 2, "both unconfirmed attempts are audited as denied");
    ok((await queueNow()) === q0 && (await clipsNow()) === c0, "still nothing created after the unconfirmed attempts");
    r = await quick(ck.qadmin, { text: "Evacuate the hall", destination: "BOTH", priority: "priority", confirmed: true });
    ok(r.status === 201 && r.json?.item?.priority === "priority" && r.json.item.destination === "BOTH", "administrator with confirmation: forced is accepted (201)", { s: r.status, b: r.text.slice(0, 160) });
    const fl = (await logs("quick_announcement")).find((l: any) => /Evacuate the hall/.test(l.detail ?? "")) as any;
    ok(fl && fl.priority === "priority" && fl.operator === "qadmin", "the accepted forced send is audited as quick_announcement with priority", fl);
    const grant = await storage.findUserByUsername("qop2");
    ok(await storage.setUserCanForce(grant!.id, true), "(setup) the grant is given to operator qop2 (the way the Users page does)");
    const re = await req(S.url, "POST", "/api/auth/login", { body: { username: "qop2", password: PW } }); ck.qop2 = re.cookie;
    r = await quick(ck.qop2, { text: "Power cut in block B", destination: "PA_ONLY", priority: "priority", confirmed: true });
    ok(r.status === 201 && r.json?.item?.priority === "priority", "operator WITH the grant and the confirmation: forced is accepted (201)", { s: r.status, b: r.text.slice(0, 160) });

    // ---------- text and field validation ----------
    q0 = await queueNow(); c0 = await clipsNow();
    const bad: [string, unknown][] = [
      ["missing text", { destination: "BOTH" }], ["empty text", { text: "", destination: "BOTH" }], ["2 characters (minimum is 3)", { text: "Hi", destination: "BOTH" }],
      ["spaces only", { text: "     ", destination: "BOTH" }], ["501 characters (maximum is 500)", { text: "a".repeat(501), destination: "BOTH" }], ["text as a number", { text: 12345, destination: "BOTH" }],
      ["text as an object", { text: { a: 1 }, destination: "BOTH" }], ["no destination", { text: "Hello there" }], ["unknown destination", { text: "Hello there", destination: "EVERYWHERE" }],
      ["unknown priority", { text: "Hello there", destination: "BOTH", priority: "urgent" }], ["unknown preset", { text: "Hello there", presetId: 999999 }],
    ];
    const pool = ["qv1", "qv2", "qv3", "qv4"]; let pi = 0; const nextV = () => ck[pool[Math.floor(pi++ / 4)]]; // the limit counts every attempt (even invalid), so spread them: 4 per user
    for (const [what, body] of bad) { const x = await quick(nextV(), body); ok(x.status === 400 || x.status === 404, `refused: ${what}`, { s: x.status, b: x.text.slice(0, 120) }); }
    r = await req(S.url, "POST", "/api/announcements/quick", { raw: "{not json", cookie: nextV() });
    ok(r.status === 400, "refused: a body that is not JSON", r.status);
    ok((await queueNow()) === q0 && (await clipsNow()) === c0, "none of the invalid requests created a clip or a queue item");
    r = await quick(nextV(), { text: "abc", destination: "BOTH" });
    ok(r.status === 201, "boundary: exactly 3 characters is accepted", r.status);
    r = await quick(nextV(), { text: "a".repeat(500), destination: "BOTH" });
    ok(r.status === 201, "boundary: exactly 500 characters is accepted", { s: r.status, b: r.text.slice(0, 120) });

    // ---------- rate limit: 6 per minute per user ----------
    const codes: number[] = [];
    for (let i = 0; i < 8; i++) codes.push((await quick(ck.qrate, { text: `Rate test number ${i}`, destination: "WEB_ONLY" })).status);
    ok(codes.slice(0, 6).every((c) => c === 201) && codes[6] === 429 && codes[7] === 429, "rate limit: 6 sends are accepted, the 7th and 8th get 429", codes);
    const lim = await quick(ck.qrate, { text: "Rate test again", destination: "WEB_ONLY" });
    ok(lim.status === 429 && /Too many announcements/.test(lim.json?.error ?? ""), "the 429 answer says why in plain words", lim.text.slice(0, 120));
    ok((await logs("quick_announcement")).filter((l: any) => l.operator === "qrate").length === 6, "the limited sends were not audited as sent (6 lines for qrate)");
    r = await quick(ck.qadmin, { text: "A different person is not limited", destination: "WEB_ONLY" });
    ok(r.status === 201, "the limit is per user: another user can still send", r.status);

    ok(!/Error:|at .*\.js:\d+/.test(S.out().split("\n").filter((l) => /quick/.test(l)).join("\n")), "no stack trace for /api/announcements/quick in the server log");
  } finally { kill(); await sleep(300); await testDb.cleanup().catch(() => {}); }
  console.log(`\n${n - failed} passed, ${failed} failed (${n} checks) on ${testDb.kind}`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { kill(); console.error(e); process.exit(1); });
