// Fuzz every control room API route with hostile input. Expectation: NO 5xx, no hang, no stack trace or internal detail in a reply,
// and the server is still alive at the end. Needs `npm run build` first. Local only: it starts its own server on 127.0.0.1.
// Run: npm run test:fuzz (SQLite) / npm run test:fuzz:pg (PostgreSQL; the important one, it rejects NUL bytes and out-of-range numbers)
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto"; import http from "http";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-fuzz-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex");
const REQ_TOKEN = crypto.randomBytes(32).toString("hex"), READ_TOKEN = crypto.randomBytes(32).toString("hex");
const PW = "Correct-horse-battery-1";
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

const stats = new Map<number, number>(); const bySection = new Map<string, Map<number, number>>(); const bad: string[] = []; let sent = 0;
const LEAK = /(node_modules|\/home\/|\.next\/|\bat async\b|\bat Object\.|SQLSTATE|syntax error at|violates|invalid byte sequence|pg_catalog|better-sqlite|node:sqlite|SQLITE_|\bstack\b(?!s))/i; // \bstack\b: the demo track album "Stacks" (rotates with the clock) is not a stack trace

type Opt = { method: string; path: string; body?: unknown; raw?: BodyInit | Buffer; headers?: Record<string, string>; cookie?: string; origin?: string | null };
let BASE = "";
async function hit(o: Opt, label: string) {
  sent++;
  const headers: Record<string, string> = { ...(o.cookie ? { cookie: o.cookie } : {}), ...o.headers };
  if (o.origin !== null && o.method !== "GET" && o.method !== "HEAD") headers.origin = o.origin ?? BASE;
  let body: BodyInit | undefined;
  if (o.raw !== undefined) body = o.raw as BodyInit;
  else if (o.body !== undefined) { body = typeof o.body === "string" && headers["x-literal"] ? o.body : JSON.stringify(o.body); headers["content-type"] ??= "application/json"; delete headers["x-literal"]; }
  try {
    const r = await fetch(BASE + o.path, { method: o.method, headers, body, redirect: "manual", signal: AbortSignal.timeout(20_000) });
    const text = await r.text().catch(() => "");
    stats.set(r.status, (stats.get(r.status) ?? 0) + 1);
    const sec = label.split(" ")[0]; const m = bySection.get(sec) ?? new Map<number, number>(); m.set(r.status, (m.get(r.status) ?? 0) + 1); bySection.set(sec, m);
    // 503 "request list is full" is the documented pending cap (WEBSITE_MAX_PENDING_REQUESTS); the fuzz fills it on purpose.
    if (r.status === 503 && /request list is full/.test(text)) return r.status;
    if (r.status >= 500) bad.push(`${r.status} ${label} ${o.method} ${o.path.slice(0, 80)} -> ${text.slice(0, 120)}`);
    else if (LEAK.test(text)) bad.push(`LEAK ${label} ${o.method} ${o.path.slice(0, 80)} -> ${text.slice(0, 160)}`);
    return r.status;
  } catch (e: any) {
    // Our own client refusing an illegal header or URL is not a server result; a timeout or a reset is.
    const m = String(e?.cause?.code ?? e?.name ?? e);
    if (/Invalid|TypeError|ERR_INVALID|CONTENT_LENGTH_MISMATCH/i.test(m) || e instanceof TypeError && !e.cause) return -1;
    stats.set(-2, (stats.get(-2) ?? 0) + 1); bad.push(`NO ANSWER (${m}) ${label} ${o.method} ${o.path.slice(0, 80)}`); return -2;
  }
}
let before: () => Promise<void> = async () => { /* set in main */ };
async function batch(items: [Opt, string][], size = 12) { for (let i = 0; i < items.length; i += size) { await before(); await Promise.all(items.slice(i, i + size).map(([o, l]) => hit(o, l))); } }

const STR = ["", " ", "\u0000", "a\u0000b", "\u0000".repeat(50), "x".repeat(130), "x".repeat(600), "x".repeat(3000), "\ud800", "\udfff", "a\ud800b", "'; DROP TABLE users;--", "\" OR 1=1 --", "%00", "%", "${7*7}", "{{7*7}}", "<script>alert(1)</script>", "\r\nSet-Cookie: x=1", "\u2028\u2029", "\u202e", "🔥".repeat(100), "__proto__", "constructor", "toString", "1e999", "-0", "NaN", "null", "undefined", "true", "../../etc/passwd", "C:\\x", "$(id)", "`id`", "2038-01-19T03:14:08Z", "+275760-09-13T00:00:00.000Z", "-000001-01-01T00:00:00Z", "9999-12-31T23:59:59Z", "0000-01-01T00:00:00Z", "2999-01-01T00:00:00.000Z"];
const ANY: unknown[] = [null, true, false, 0, -1, 1.5, 1e308, -1e308, 2147483647, 2147483648, 9007199254740993, Number.MIN_SAFE_INTEGER, [], {}, [1], [[]], { a: 1 }, { __proto__: { x: 1 } }, JSON.parse('{"__proto__":{"polluted":1}}'), { toString: 1 }, "1", "-1", "0", "2147483648", "99999999999999999999"];
const VALUES = [...STR, ...ANY];
const IDS = ["0", "-1", "1.5", "abc", "%00", "%", "%ZZ", "%ff%fe", "99999999999999999999", "2147483647", "2147483648", "1e3", "0x10", "%201", "1%20", "1;2", "1,2", "null", "NaN", "Infinity", "constructor", "__proto__", "..%2f..%2fetc%2fpasswd", "%2e%2e", "a".repeat(5000), "1".repeat(400), "٣", "１"];

function mutate(base: Record<string, unknown>, label: string, mk: (b: unknown) => Opt): [Opt, string][] {
  const out: [Opt, string][] = [];
  for (const k of Object.keys(base)) for (const v of VALUES) out.push([mk({ ...base, [k]: v }), `${label}.${k}`]);
  for (const k of Object.keys(base)) { const { [k]: _drop, ...rest } = base; out.push([mk(rest), `${label}.-${k}`]); }
  return out;
}
const SHAPES: [string, Partial<Opt>][] = [
  ["empty body", { raw: "" }], ["invalid json", { raw: "{", headers: { "content-type": "application/json" } }], ["json null", { raw: "null", headers: { "content-type": "application/json" } }],
  ["json array", { raw: "[]", headers: { "content-type": "application/json" } }], ["json number", { raw: "123", headers: { "content-type": "application/json" } }], ["json string", { raw: '"s"', headers: { "content-type": "application/json" } }],
  ["deep nesting", { raw: "[".repeat(50_000) + "]".repeat(50_000), headers: { "content-type": "application/json" } }], ["deep object", { raw: '{"a":'.repeat(20_000) + "1" + "}".repeat(20_000), headers: { "content-type": "application/json" } }],
  ["text/plain", { raw: '{"a":1}', headers: { "content-type": "text/plain" } }], ["no content type", { raw: '{"a":1}', headers: { "content-type": "" } }], ["form encoded", { raw: "a=1&b=2", headers: { "content-type": "application/x-www-form-urlencoded" } }],
  ["multipart on a json route", { raw: "garbage", headers: { "content-type": "multipart/form-data; boundary=zz" } }], ["bad charset", { raw: '{"a":1}', headers: { "content-type": "application/json; charset=utf-7" } }],
  ["invalid utf8", { raw: Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x3a, 0x31, 0x7d]), headers: { "content-type": "application/json" } }], ["BOM", { raw: "\ufeff{}", headers: { "content-type": "application/json" } }],
  ["duplicate keys", { raw: '{"status":"approved","status":"x","from":"pending","from":1}', headers: { "content-type": "application/json" } }], ["1 MB body", { raw: JSON.stringify({ title: "x".repeat(1_000_000) }), headers: { "content-type": "application/json" } }],
  ["gzip lie", { raw: "not gzip", headers: { "content-type": "application/json", "content-encoding": "gzip" } }],
];

function wav(bytes = 2000) { const b = Buffer.alloc(bytes); b.write("RIFF", 0); b.writeUInt32LE(bytes - 8, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(bytes - 44, 40); return b; }
function form(file: Blob | string | null, name: string, f: Record<string, string> = {}) { const fd = new FormData(); if (typeof file === "string") fd.set("file", file); else if (file !== null) fd.set("file", file, name); for (const [k, v] of Object.entries(f)) fd.set(k, v); return fd; }

async function signIn(username: string) {
  const r = await fetch(BASE + "/api/auth/login", { method: "POST", headers: { "content-type": "application/json", origin: BASE }, body: JSON.stringify({ username, password: PW }) });
  const c = (r.headers.get("set-cookie") ?? "").split(";")[0]; if (r.status !== 200 || !c) throw new Error(`sign-in as ${username} failed: ${r.status}`); return c;
}
const enc = (v: string) => { try { return encodeURIComponent(v); } catch { return "%ED%A0%80"; } }; // a lone surrogate cannot be encoded: send its raw (invalid) UTF-8 bytes instead
const rest = (n: number) => `http://127.0.0.1:${n}`;

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword } = await import("../src/lib/crypto");
  const { getDb } = await import("../src/lib/db");
  for (const [u, role] of [["fzadmin", "admin"], ["fzop", "operator"], ["fzrj", "rj"]] as const) await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  const aud: number[] = [];
  for (let i = 0; i < 4; i++) { const buf = wav(); const fn = storage.saveAudio(buf, "wav"); aud.push((await storage.createAnnouncement({ title: `fz ${i}`, description: "d", category: "General", filename: fn, mime: "audio/wav", size_bytes: buf.length, duration_sec: 0.1, status: i === 3 ? "draft" : "active", source: "upload", created_by: "seed" })).id); }
  for (let i = 0; i < 4; i++) await storage.createSongRequest({ song: `s${i}`, artist: "a", requester_name: "n", message: "m", contact: "c" });
  for (const k of ["shows", "rjs", "podcasts"] as const) await storage.createContent(k, k === "rjs" ? { slug: "fz-x", status: "published", name: "N", bio: "b" } : k === "shows" ? { slug: "fz-x", status: "published", title: "T", description: "d", schedule_text: "s" } : { slug: "fz-x", status: "published", title: "T", description: "d", url: "https://example.org/" });
  await storage.createSchedule({ announcement_id: aud[0], title: "fz 0", destination: "WEB_ONLY", priority: "normal", run_at: new Date(Date.now() + 86_400_000).toISOString(), created_by: "seed" });

  const port = 4900 + Math.floor(Math.random() * 300); BASE = rest(port);
  const log = path.join(tmp, "next.log");
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "off", TRUST_PROXY: "false", MAX_UPLOAD_MB: "10", WEBSITE_REQUESTS_TOKEN: REQ_TOKEN, WEBSITE_READ_TOKEN: READ_TOKEN },
    detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c);
  for (let i = 0; i < 100; i++) { try { if ((await fetch(BASE + "/login")).status === 200) break; } catch { /* not up */ } await sleep(300); }
  const admin = await signIn("fzadmin"), op = await signIn("fzop"), rj = await signIn("fzrj");
  // Limits answer 429, which is correct but would hide the code behind them: reset them before every chunk so the fuzz reaches it.
  const clear = async () => { const db = await getDb(); await db.run("DELETE FROM rate_hits WHERE bucket LIKE ?", "%"); await db.run("DELETE FROM login_failures WHERE subject LIKE ?", "%"); };
  before = clear;
  const roles: [string, string | undefined][] = [["admin", admin], ["operator", op], ["rj", rj], ["anonymous", undefined]];

  // Route table: [method, path template, valid base body or null]. {id} {kind} are replaced by hostile or real values.
  const JSONR: [string, string, Record<string, unknown> | null][] = [
    ["POST", "/api/queue", { announcementId: aud[0], destination: "BOTH", priority: "normal", confirmed: false }],
    ["POST", "/api/schedule", { announcementId: aud[0], runAt: new Date(Date.now() + 3_600_000).toISOString(), destination: "BOTH", priority: "normal", confirmed: false }],
    ["POST", "/api/tts", { text: "hello there", voice: "demo" }],
    ["PATCH", `/api/announcements/${aud[1]}`, { action: "update", title: "tt", description: "d", category: "General" }],
    ["PATCH", `/api/requests/1`, { from: "pending", status: "approved", note: "n" }],
    ["POST", "/api/admin/content/shows", { slug: "fz-new", status: "published", title: "T", description: "d", schedule_text: "s" }],
    ["POST", "/api/admin/content/rjs", { slug: "fz-new", status: "published", name: "N", bio: "b" }],
    ["POST", "/api/admin/content/podcasts", { slug: "fz-new", status: "published", title: "T", description: "d", url: "https://example.org/" }],
    ["PATCH", "/api/admin/content/shows/1", { slug: "fz-up", status: "hidden", title: "T2", description: "d", schedule_text: "s" }],
    ["PATCH", "/api/admin/content/podcasts/1", { url: "https://example.org/x", title: "T2" }],
    ["PATCH", "/api/users/2", { canForce: true }],
    ["PUT", "/api/random", { enabled: false, timezone: "UTC", allowed_from: "09:00", allowed_to: "21:00", min_gap_minutes: 30, max_gap_minutes: 60, allow_during_live_dj: false, categories: [{ category: "General", enabled: true, destination: "WEB_ONLY" }] }],
    ["POST", "/api/random/pause", { paused: false }],
    ["POST", "/api/random/clips", { announcementId: aud[0], enabled: true }],
    ["POST", "/api/auth/login", { username: "victim-none", password: "nope-nope-nope" }],
  ];

  // 1. Hostile field values on every JSON route, as each role (the admin pass reaches the deepest code; others test refusal paths).
  for (const [m, p, base] of JSONR) {
    for (const [rname, cookie] of rname_pick(roles, p)) {
      await clear();
      await batch(mutate(base!, `${rname} ${m} ${p}`, (b) => ({ method: m, path: p, body: b, cookie })));
      for (const [sn, s] of SHAPES) { await clear(); await hit({ method: m, path: p, cookie, ...s }, `${rname} ${m} ${p} shape:${sn}`); }
    }
  }
  // 2. Hostile path parameters.
  const idRoutes: [string, (id: string) => string, Record<string, unknown> | null][] = [
    ["DELETE", (id) => `/api/queue/${id}`, null], ["DELETE", (id) => `/api/schedule/${id}`, null], ["GET", (id) => `/api/announcements/${id}/audio`, null],
    ["PATCH", (id) => `/api/announcements/${id}`, { action: "archive" }], ["DELETE", (id) => `/api/announcements/${id}`, null], ["GET", (id) => `/api/tts/${id}`, null], ["POST", (id) => `/api/tts/${id}`, { title: "tt", category: "General", text: "x" }],
    ["PATCH", (id) => `/api/requests/${id}`, { from: "pending", status: "approved" }], ["PATCH", (id) => `/api/admin/content/shows/${id}`, { title: "x" }], ["DELETE", (id) => `/api/admin/content/shows/${id}`, null],
    ["PATCH", (id) => `/api/admin/content/${id}/1`, { title: "x" }], ["GET", (id) => `/api/admin/content/${id}`, null], ["POST", (id) => `/api/admin/content/${id}`, { slug: "q", title: "x" }],
  ];
  await clear();
  for (const [m, f, body] of idRoutes) { await clear(); await batch(IDS.map((id) => [{ method: m, path: f(id), cookie: admin, ...(body ? { body } : {}) }, `path ${m} ${f(":id")}`] as [Opt, string])); }
  // 3. Query strings and unsupported methods.
  const QN = ["from", "to", "operator", "action", "status", "archived", "limit", "page", "id", "kind", "q", "__proto__", "constructor", "x[]", "x[a]"];
  const getRoutes = ["/api/station", "/api/logs", "/api/announcements", "/api/queue", "/api/requests", "/api/schedule", "/api/tts", "/api/health", "/api/admin/content/shows", "/api/website/content"];
  for (const p of getRoutes) {
    await clear();
    const items: [Opt, string][] = [];
    for (const n of QN) for (const v of STR.slice(0, 30)) items.push([{ method: "GET", path: `${p}?${enc(n)}=${enc(v)}`, cookie: admin, headers: p.includes("website") ? { authorization: `Bearer ${READ_TOKEN}` } : {} }, `query ${p}?${n}`]);
    for (const raw of ["?%00=1", "?a=%00", "?a=%ZZ", "?" + "a=1&".repeat(3000), "?from=" + "9".repeat(5000), "?" + "%00".repeat(2000)]) items.push([{ method: "GET", path: p + raw, cookie: admin }, `rawquery ${p}`]);
    await batch(items);
  }
  const allPaths = ["/api/users", "/api/users/2", "/api/random", "/api/random/pause", "/api/random/clips", "/api/admin/content/shows", "/api/admin/content/shows/1", "/api/announcements", "/api/announcements/1", "/api/announcements/1/audio", "/api/auth/login", "/api/auth/logout", "/api/health", "/api/logs", "/api/queue", "/api/queue/1", "/api/requests", "/api/requests/1", "/api/schedule", "/api/schedule/1", "/api/station", "/api/tts", "/api/tts/1", "/api/website/content", "/api/website/public/song-requests", "/api/website/song-requests"];
  for (const p of allPaths) for (const m of ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "HEAD"]) for (const [, c0] of [["a", admin], ["n", undefined]] as const) { await clear(); const cookie = p === "/api/auth/logout" && c0 ? await signIn("fzop") : c0; /* logout revokes the session it is sent with */ await hit({ method: m, path: p, cookie }, `method ${m} ${p}`); }
  // 4. Uploads. (Sections must run with a live session: a 401 here would mean the upload code was never reached.)
  { const probe = await hit({ method: "GET", path: "/api/announcements", cookie: admin }, "probe"); if (probe !== 200) throw new Error(`admin session is no longer valid (${probe}); the fuzz would not reach the code under test`); }
  await clear();
  const up: [string, FormData | string | Buffer, Record<string, string>?][] = [];
  const goodF = { title: "Upload title", description: "d", category: "General" };
  const goodFile = new Blob([new Uint8Array(wav())], { type: "audio/wav" });
  up.push(["good", form(goodFile, "a.wav", goodF)], ["no file", form(null, "", goodF)], ["file is a string", form("text", "", goodF)], ["empty file", form(new Blob([]), "a.wav", goodF)], ["garbage wav", form(new Blob(["RIFFxxxxWAVE"]), "a.wav", goodF)]);
  for (const nm of ["", "a", "../../x.wav", "a\u0000.wav", "a.wav\u0000.exe", "a.WAV", "a.mp3", "a.mp3.exe", "a.php", ".wav", "x".repeat(3000) + ".wav", "con.wav", "a b.wav", "é.wav", "a.wav%00"]) up.push([`filename ${JSON.stringify(nm).slice(0, 30)}`, form(goodFile, nm, goodF)]);
  for (const k of ["title", "description", "category"]) for (const v of STR) up.push([`field ${k}=${JSON.stringify(v).slice(0, 20)}`, form(goodFile, "a.wav", { ...goodF, [k]: v })]);
  for (const bytes of [0, 1, 43, 44, 45, 1000]) up.push([`wav ${bytes} bytes`, form(new Blob([new Uint8Array(wav().subarray(0, bytes))]), "a.wav", goodF)]);
  const hdr = wav(); hdr.writeUInt32LE(0xffffffff, 40); up.push(["wav data length 4 GB", form(new Blob([new Uint8Array(hdr)]), "a.wav", goodF)]); const h2 = wav(); h2.writeUInt32LE(0, 28); up.push(["wav byte rate 0", form(new Blob([new Uint8Array(h2)]), "a.wav", goodF)]);
  const h3 = wav(); h3.writeUInt32LE(0xffffffff, 28); up.push(["wav byte rate max", form(new Blob([new Uint8Array(h3)]), "a.wav", goodF)]);
  const u32 = (n: number) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
  for (const [l, parts] of [["fmt chunk cut off at the end", ["RIFF", u32(100), "WAVE", "JUNK", u32(20), Buffer.alloc(20), "fmt ", u32(0)]], ["fmt chunk 4 bytes before end", ["RIFF", u32(100), "WAVE", "JUNK", u32(20), Buffer.alloc(20), "fmt ", u32(16), Buffer.alloc(4)]], ["chunk size 4 GB", ["RIFF", u32(100), "WAVE", "JUNK", u32(0xffffffff), Buffer.alloc(40)]]] as [string, (string | Buffer)[]][])
    up.push([`crafted wav: ${l}`, form(new Blob([new Uint8Array(Buffer.concat(parts.map((x) => (typeof x === "string" ? Buffer.from(x, "ascii") : x))))]), "a.wav", goodF)]);
  up.push(["truncated multipart", Buffer.from('--B\r\nContent-Disposition: form-data; name="file"; filename="a.wav"\r\n\r\nabc'), { "content-type": "multipart/form-data; boundary=B" }]);
  up.push(["multipart no boundary", "x", { "content-type": "multipart/form-data" }], ["multipart empty boundary", "x", { "content-type": "multipart/form-data; boundary=" }], ["multipart huge boundary", "x", { "content-type": "multipart/form-data; boundary=" + "b".repeat(5000) }]);
  up.push(["octet-stream", Buffer.from("x"), { "content-type": "application/octet-stream" }], ["json to upload", JSON.stringify({ a: 1 }), { "content-type": "application/json" }], ["declared length lies", "x", { "content-type": "multipart/form-data; boundary=z", "content-length": "99999999999" }]);
  const items: [Opt, string][] = [];
  for (const [l, b, h] of up) for (const [rname, cookie] of [["admin", admin], ["rj", rj], ["anon", undefined]] as const) { if (rname !== "admin" && l !== "good" && l !== "no file") continue; items.push([{ method: "POST", path: "/api/announcements", raw: b as BodyInit, headers: h, cookie }, `upload ${rname} ${l}`]); }
  await batch(items, 6);
  // 5. Website token routes.
  await clear();
  const wbase = { song: "Song", artist: "Artist", name: "Name", message: "Hi", contact: "a@b.c", clientId: "abc" };
  const tokens = ["", "Bearer", "Bearer ", "bearer " + REQ_TOKEN, "Basic " + REQ_TOKEN, "Bearer " + READ_TOKEN, "Bearer x", "Bearer " + "x".repeat(10_000), "Bearer " + REQ_TOKEN + " ", "Bearer  " + REQ_TOKEN, "Bearer " + REQ_TOKEN.slice(0, -1), "Bearer " + REQ_TOKEN + "x", "Bearer \u00e9", "Bearer " + "\t" + REQ_TOKEN];
  for (const p of ["/api/website/song-requests", "/api/website/public/song-requests"]) {
    await batch(tokens.map((t) => [{ method: "POST", path: p, body: wbase, headers: { authorization: t } }, `website token ${t.slice(0, 15)}`] as [Opt, string]));
    for (const [k, vs] of Object.entries({ song: VALUES, title: VALUES, artist: VALUES, name: VALUES, message: VALUES, contact: VALUES, clientId: VALUES })) { await clear(); await batch(vs.map((v) => [{ method: "POST", path: p, body: { ...wbase, [k]: v }, headers: { authorization: `Bearer ${REQ_TOKEN}` } }, `website ${p} ${k}`] as [Opt, string])); }
    await clear();
    for (const [sn, s] of SHAPES) { await clear(); await hit({ method: "POST", path: p, ...s, headers: { authorization: `Bearer ${REQ_TOKEN}`, ...(s.headers ?? {}) } }, `website ${p} shape:${sn}`); }
  }
  await batch(tokens.map((t) => [{ method: "GET", path: "/api/website/content", headers: { authorization: t } }, `website content token ${t.slice(0, 15)}`] as [Opt, string]));
  // 6. Cookies of every kind on pages and APIs; hostile URLs.
  const cookieJunk = ["cr_session=", "cr_session=.", "cr_session=" + "a".repeat(8000), "cr_session=%00", "cr_session=\u00e9", "cr_session=a.b.c", "cr_session=" + admin.split("=")[1] + "x", "cr_session=" + admin.split("=")[1].split(".")[0] + "."];
  for (const ck of cookieJunk) for (const p of ["/", "/logs", "/requests", "/schedule", "/api/station", "/api/logs"]) await hit({ method: "GET", path: p, headers: { cookie: ck } }, `cookie ${ck.slice(0, 20)}`);
  for (const p of ["/%00", "/api/%00", "/api/logs%00", "/%ff", "/api/queue/%", "//", "/api//queue", "/api/queue/../logs", "/api/queue/./1", "/.env", "/_next/../.env", "/api/" + "a".repeat(10_000), "/" + "a/".repeat(2000), "/login?next=//evil.example", "/login?next=%00"]) await hit({ method: "GET", path: p, cookie: admin }, `url ${p.slice(0, 30)}`);
  // 7. Page routes with a valid session: no 500 on pages either.
  for (const p of ["/", "/announcements", "/library", "/tts", "/schedule", "/monitoring", "/logs", "/requests", "/login", "/nope"]) for (const [, ck] of roles) await hit({ method: "GET", path: p, cookie: ck }, `page ${p}`);

  // A declared length far over the limit must be refused from the headers alone (413), without waiting for a body that never comes.
  for (const [len, ct] of [["99999999999", "multipart/form-data; boundary=z"], ["20000000", "multipart/form-data; boundary=z"], ["-5", "multipart/form-data; boundary=z"], ["abc", "multipart/form-data; boundary=z"], ["1e9", "multipart/form-data; boundary=z"]]) {
    const st = await new Promise<number>((resolve) => { const r = http.request({ host: "127.0.0.1", port, path: "/api/announcements", method: "POST", headers: { cookie: admin, origin: BASE, "content-type": ct, "content-length": len } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); r.destroy(); }); r.on("error", () => resolve(-1)); const t = setTimeout(() => { r.destroy(); resolve(0); }, 8000); r.on("close", () => clearTimeout(t)); r.write("x"); });
    sent++; stats.set(st, (stats.get(st) ?? 0) + 1); if (st >= 500 || st === 0) bad.push(`declared length ${len}: ${st === 0 ? "no answer" : st}`);
    console.log(`  declared content-length ${len} -> ${st}`);
  }
  // Still alive?
  const alive = (await fetch(BASE + "/api/health")).status;
  const out = fs.readFileSync(log, "utf8");
  const trace = out.split("\n").filter((l) => /^\s+at |Error:|ERROR|\bcode: '/.test(l));
  console.log(`\nsent ${sent} requests on ${testDb.kind}; statuses: ${[...stats.entries()].sort((a, b) => a[0] - b[0]).map(([s, n]) => `${s}x${n}`).join(" ")}`);
  for (const [sec, m] of [...bySection.entries()].sort()) console.log(`  ${sec.padEnd(10)} ${[...m.entries()].sort((a, b) => a[0] - b[0]).map(([k, n]) => `${k}x${n}`).join(" ")}`);
  console.log(`server alive after the run: health answered ${alive}`);
  const uniq = [...new Set(bad)];
  for (const b of uniq.slice(0, 60)) console.log("PROBLEM", b);
  if (uniq.length > 60) console.log(`... and ${uniq.length - 60} more`);
  if (trace.length) { console.log(`server log has ${trace.length} error/stack lines; first ones:`); for (const l of trace.slice(0, 12)) console.log("   LOG", l.slice(0, 200)); }
  const failed = uniq.length > 0 || alive >= 500 || trace.length > 0;
  console.log(failed ? `FUZZ FAILED: ${uniq.length} problem(s), ${trace.length} log line(s)` : "FUZZ OK: 0 responses of 500 or more, no internal detail in replies, no errors in the server log");
  await testDb.cleanup().catch(() => { /* best effort */ });
  return failed ? 1 : 0;
}
function rname_pick(roles: [string, string | undefined][], p: string): [string, string | undefined][] {
  // Login takes no session; every other route is tried as admin (deepest code), operator, rj and anonymous.
  return p === "/api/auth/login" ? [["anonymous", undefined]] : roles;
}
main().then((c) => { kill(); process.exit(c); }).catch((e) => { console.error(e); kill(); process.exit(2); });
