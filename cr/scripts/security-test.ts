// Hostile requests against REAL local `next start` processes (needs `npm run build` first). CR_TEST_DB=sqlite|postgres.
// Two servers share one database, so revocation, lockout and guess limits are checked across processes.
// Local only: it starts its own servers on 127.0.0.1 and never targets another host. Run: npm run test:security / test:security:pg
import fs from "fs"; import os from "os"; import path from "path"; import crypto from "crypto"; import http from "http";
import { spawn, ChildProcess } from "child_process";
import { setupTestDb } from "./testdb";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-sec-"));
process.env.DATA_DIR = tmp; process.env.SEED_DEMO_DATA = "false";
const SECRET = crypto.randomBytes(32).toString("hex");
const PW = "Correct-horse-battery-1";
const MB = 1024 * 1024;
let n = 0, failed = 0;
const ok = (c: unknown, m: string, info?: unknown) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const kids: ChildProcess[] = [];
const kill = () => kids.forEach((k) => { try { process.kill(-k.pid!, "SIGKILL"); } catch { /* gone */ } });

function serve(port: number) {
  const log = path.join(tmp, `next-${port}.log`);
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], {
    env: { ...process.env, NODE_ENV: "production", SESSION_SECRET: SECRET, WORKER_MODE: "off", TRUST_PROXY: "false", MAX_UPLOAD_MB: "10" },
    detached: true, stdio: ["ignore", fs.openSync(log, "w"), fs.openSync(log, "a")] });
  kids.push(c);
  return { url: `http://127.0.0.1:${port}`, port, out: () => fs.readFileSync(log, "utf8") };
}
async function ready(url: string, ms = 30_000) { const t = Date.now(); while (Date.now() - t < ms) { try { if ((await fetch(url + "/login")).status === 200) return true; } catch { /* not up */ } await sleep(300); } return false; }

async function req(base: string, method: string, p: string, o: { body?: unknown; raw?: BodyInit; cookie?: string; headers?: Record<string, string>; origin?: string | null } = {}) {
  const origin = o.origin === undefined ? (method === "GET" ? null : base) : o.origin;
  const r = await fetch(base + p, { method, redirect: "manual",
    headers: { ...(o.body !== undefined ? { "content-type": "application/json" } : {}), ...(o.cookie ? { cookie: o.cookie } : {}), ...(origin !== null ? { origin } : {}), ...o.headers },
    body: o.raw ?? (o.body !== undefined ? JSON.stringify(o.body) : undefined) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text, headers: r.headers, cookie: (r.headers.get("set-cookie") ?? "").split(";")[0] };
}
const login = (base: string, username: string, password: string, extra: Parameters<typeof req>[3] = {}) => req(base, "POST", "/api/auth/login", { body: { username, password }, ...extra });

/** Sends headers and the first part of a body, never finishes it, and reports the status if the server answers anyway. */
function unfinished(port: number, p: string, headers: Record<string, string>, firstChunk: Buffer, waitMs = 5000) {
  return new Promise<number>((resolve) => {
    const r = http.request({ host: "127.0.0.1", port, path: p, method: "POST", headers });
    const t = setTimeout(() => { r.destroy(); resolve(0); }, waitMs);
    r.on("response", (res) => { clearTimeout(t); res.resume(); resolve(res.statusCode ?? 0); r.destroy(); });
    r.on("error", () => { /* the server may reset the connection after answering */ });
    r.write(firstChunk);
  });
}

function wavOf(bytes: number) {
  const b = Buffer.alloc(bytes);
  b.write("RIFF", 0); b.writeUInt32LE(bytes - 8, 4); b.write("WAVEfmt ", 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(8000, 24); b.writeUInt32LE(16000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write("data", 36); b.writeUInt32LE(bytes - 44, 40);
  return b;
}
async function upload(base: string, bytes: number, title: string, cookie: string, origin: string | null = base) {
  const form = new FormData();
  form.set("title", title); form.set("category", "General");
  form.set("file", new Blob([new Uint8Array(wavOf(bytes))], { type: "audio/wav" }), "t.wav");
  try { const r = await req(base, "POST", "/api/announcements", { raw: form, cookie, origin }); return r.status; }
  catch { return -1; } // connection reset before the reply could be read
}

async function main() {
  const testDb = await setupTestDb(tmp);
  const { storage } = await import("../src/lib/adapters/storage");
  const { hashPassword, signToken } = await import("../src/lib/crypto");
  for (const [u, role] of [["secadmin", "admin"], ["secop", "operator"], ["secrj", "rj"], ["victim", "operator"], ["bystander", "operator"]] as const)
    await storage.createUser({ username: u, display_name: u, role, password_hash: hashPassword(PW) });
  const adminRec = (await storage.findUserByUsername("secadmin"))!;
  const base = 4600 + Math.floor(Math.random() * 300);
  const A = serve(base), B = serve(base + 1);
  try {
    ok(await ready(A.url) && await ready(B.url), `two production servers started on ${testDb.kind}`);
    const signedIn = await login(A.url, "secadmin", PW);
    ok(signedIn.status === 200 && signedIn.cookie.startsWith("cr_session="), "control: the administrator can sign in", signedIn.status);
    const admin = signedIn.cookie;
    ok(/HttpOnly/i.test(signedIn.headers.get("set-cookie")!) && /Secure/i.test(signedIn.headers.get("set-cookie")!) && /SameSite=lax/i.test(signedIn.headers.get("set-cookie")!), "session cookie is HttpOnly, Secure and SameSite=Lax");

    // ---- forged cookies ----
    const [body, sig] = admin.slice("cr_session=".length).split(".");
    const payload = JSON.parse(Buffer.from(body, "base64url").toString());
    const ph = crypto.createHash("sha256").update(adminRec.password_hash).digest("hex").slice(0, 16);
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString("base64url");
    const good = { uid: adminRec.id, jti: crypto.randomUUID(), ph, exp: Date.now() + 3600_000 };
    const forged: [string, string][] = [
      ["garbage", "garbage"],
      ["unsigned payload", b64(good)],
      ["empty signature", b64(good) + "."],
      ["signed with another secret", signToken(good, "x".repeat(64))],
      ["signed with the published development secret", signToken(good, "dev-only-insecure-secret-change-me")],
      ["real signature on an altered payload", `${b64({ ...payload, uid: payload.uid + 1 })}.${sig}`],
      ["correct secret but expired", signToken({ ...good, exp: Date.now() - 1000 }, SECRET)],
      ["correct secret but no session id", signToken({ uid: adminRec.id, ph, exp: good.exp }, SECRET)],
      ["correct secret but wrong password tag", signToken({ ...good, ph: "0".repeat(16) }, SECRET)],
    ];
    const pages = ["/", "/announcements", "/library", "/tts", "/schedule", "/monitoring", "/logs", "/requests", "/random", "/users"];
    const apis = ["/api/station", "/api/logs", "/api/announcements", "/api/queue", "/api/requests", "/api/users", "/api/random"];
    for (const [name, token] of forged) {
      const cookie = `cr_session=${token}`;
      const a = await Promise.all(apis.map((p) => req(A.url, "GET", p, { cookie })));
      const pg = await Promise.all(pages.map((p) => req(A.url, "GET", p, { cookie })));
      const pagesOk = pg.every((r) => (r.status === 307 && /\/(login)?$/.test(r.headers.get("location") ?? "")) );
      ok(a.every((r) => r.status === 401) && pagesOk, `forged cookie (${name}): APIs 401, pages redirect, no 500`, { api: a.map((r) => r.status), pages: pg.map((r) => r.status) });
    }

    // ---- middleware bypass header (CVE-2025-29927 shape) ----
    for (const v of ["middleware", "src/middleware", "middleware:middleware:middleware:middleware:middleware", "src/middleware:src/middleware:src/middleware:src/middleware:src/middleware"]) {
      const h = { "x-middleware-subrequest": v };
      const a = await req(A.url, "GET", "/api/logs", { headers: h }), p = await req(A.url, "GET", "/logs", { headers: h });
      ok(a.status === 401 && p.status === 307, `x-middleware-subrequest '${v.slice(0, 40)}' does not bypass sign-in`, [a.status, p.status]);
    }

    // ---- login CSRF and Origin "null" ----
    for (const origin of ["https://evil.example", "null", "not a url", `http://127.0.0.1.evil.example:${A.port}`]) {
      const r = await login(A.url, "secadmin", PW, { origin });
      ok(r.status === 403 && !r.cookie, `login with Origin '${origin}' is refused (403) and sets no cookie`, r.status);
    }
    const formPost = await req(A.url, "POST", "/api/auth/login", { raw: JSON.stringify({ username: "secadmin", password: PW }), headers: { "content-type": "text/plain" }, origin: "https://evil.example" });
    ok(formPost.status === 403 && !formPost.cookie, "cross-site text/plain form login is refused");
    for (const [m, p] of [["POST", "/api/auth/logout"], ["POST", "/api/queue"], ["POST", "/api/tts"], ["POST", "/api/schedule"], ["PATCH", "/api/requests/1"], ["DELETE", "/api/announcements/1"], ["POST", "/api/admin/content/shows"]] as const) {
      const nul = await req(A.url, m, p, { body: {}, cookie: admin, origin: "null" }), evil = await req(A.url, m, p, { body: {}, cookie: admin, origin: "https://evil.example" });
      ok(nul.status === 403 && evil.status === 403, `${m} ${p}: Origin null and foreign Origin give 403, not 500`, [nul.status, evil.status]);
    }
    ok((await upload(A.url, 2000, "csrf upload", admin, "null")) === 403, "upload with Origin null is refused (403)");
    ok((await req(A.url, "GET", "/api/station", { cookie: admin })).status === 200, "control: the session survived the refused cross-site logout");

    // ---- security headers ----
    for (const p of ["/login", "/", "/api/health", "/api/station", "/api/announcements", "/nope-404"]) {
      const h = (await req(A.url, "GET", p)).headers;
      const csp = h.get("content-security-policy") ?? "";
      ok(h.get("x-frame-options") === "DENY" && h.get("x-content-type-options") === "nosniff" && h.get("referrer-policy") === "same-origin"
        && /frame-ancestors 'none'/.test(csp) && /object-src 'none'/.test(csp) && /form-action 'self'/.test(csp) && /max-age=\d{6,}/.test(h.get("strict-transport-security") ?? "")
        && !h.get("x-powered-by") && !h.get("access-control-allow-origin"), `security headers on ${p} (no X-Powered-By, no CORS)`);
    }

    // ---- oversized login body ----
    const big = await login(A.url, "secadmin", "x".repeat(20_000));
    ok(big.status === 413, "20 KB login body is refused (413)", big.status);
    const early = await unfinished(A.port, "/api/auth/login", { "content-type": "application/json", "transfer-encoding": "chunked" }, Buffer.alloc(64 * 1024, 97));
    ok(early === 413, "chunked login body is refused (413) as soon as it passes the limit, without waiting for the rest", early);
    const declared = await unfinished(A.port, "/api/auth/login", { "content-type": "application/json", "content-length": String(20 * MB) }, Buffer.alloc(16, 97));
    ok(declared === 413, "a declared 20 MB login body is refused before it is read", declared);

    // ---- uploads ----
    const count = async () => (await storage.listAnnouncements(true)).length;
    const files = () => { try { return fs.readdirSync(path.join(tmp, "audio")).length; } catch { return 0; } };
    const under = Math.round(9.9 * MB);
    const nine = await upload(A.url, under, "nine point nine", admin);
    ok(nine === 201, "9.9 MB upload is accepted (201)", nine);
    const stored = (await storage.listAnnouncements(true)).find((x) => x.title === "nine point nine");
    ok(stored?.size_bytes === under && fs.statSync(storage.audioPath(stored.filename)!).size === under, "the 9.9 MB file is stored complete, not truncated", stored?.size_bytes);
    const before = [await count(), files()];
    const over = await upload(A.url, 11 * MB, "eleven", admin);
    ok(over === 413, "11 MB upload is refused with 413, not 500", over);
    const chunked = await unfinished(A.port, "/api/announcements", { cookie: admin, origin: A.url, "content-type": "multipart/form-data; boundary=x", "transfer-encoding": "chunked" }, Buffer.alloc(1024));
    ok(chunked === 413, "upload without a declared length is refused (413)", chunked);
    ok((await count()) === before[0] && files() === before[1], "refused uploads leave no row and no file");
    const anonSmall = await upload(A.url, 2000, "anon", ""), anonBig = await upload(A.url, 9 * MB, "anon big", "");
    ok(anonSmall === 401, "upload without a session is refused (401)", anonSmall);
    ok(anonBig === 401 || anonBig === -1, "large upload without a session is refused", anonBig);
    ok((await upload(A.url, 2000, "forged", `cr_session=${signToken(good, "y".repeat(64))}`)) === 401, "upload with a forged cookie is refused (401)");
    const rj = (await login(A.url, "secrj", PW)).cookie;
    ok((await upload(A.url, 2000, "rj upload", rj)) === 403, "read-only role cannot upload (403)");
    ok((await count()) === before[0] && files() === before[1], "no refused caller added a row or file");

    // ---- Session 16: new admin-only and role-limited routes, with real sessions ----
    const secop = (await login(A.url, "secop", PW)).cookie;
    const get = async (u: string, p: string, cookie: string) => (await fetch(u + p, { headers: { cookie }, redirect: "manual" }));
    ok((await get(A.url, "/api/users", secop)).status === 403 && (await get(A.url, "/api/users", rj)).status === 403 && (await get(A.url, "/api/users", admin)).status === 200, "GET /api/users: admin only (operator 403, rj 403)");
    ok((await get(A.url, "/api/random", rj)).status === 403 && (await get(A.url, "/api/random", secop)).status === 200, "GET /api/random: rj 403, operator 200");
    const loc = async (p: string, c: string) => { const r = await get(A.url, p, c); return `${r.status} ${r.headers.get("location") ?? ""}`.trim(); };
    ok(/^30[78] \/$/.test(await loc("/users", secop)) && /^30[78] \/$/.test(await loc("/users", rj)), "page /users redirects operator and rj home (admin only)");
    ok(/^30[78] \/$/.test(await loc("/random", rj)), "page /random redirects rj home");
    const adminId = adminRec.id, victimId = (await storage.findUserByUsername("victim"))!.id;
    const pd = (id: number, cookie: string, o = A.url) => req(A.url, "PATCH", `/api/users/${id}`, { body: { canForce: true }, cookie, origin: o });
    ok((await pd(victimId, secop)).status === 403 && (await pd(victimId, rj)).status === 403 && (await pd(victimId, admin, "http://evil.example")).status === 403 && (await pd(victimId, "")).status === 401, "PATCH /api/users/:id: operator 403, rj 403, cross-origin 403, anonymous 401");
    ok(Number((await storage.findUserById(victimId))!.can_force) === 0 && adminId > 0, "none of those refused calls changed anyone's grant");
    ok((await req(A.url, "PUT", "/api/random", { body: { enabled: true }, cookie: secop, origin: A.url })).status === 403 && (await req(A.url, "POST", "/api/random/pause", { body: { paused: true }, cookie: rj, origin: A.url })).status === 403, "PUT /api/random as operator and pause as rj are refused (403)");


    // ---- cookie reuse after logout ----
    const one = (await login(A.url, "secop", PW)).cookie, two = (await login(A.url, "secop", PW)).cookie;
    ok((await req(B.url, "GET", "/api/station", { cookie: one })).status === 200, "control: copied cookie works before sign-out");
    ok((await req(A.url, "POST", "/api/auth/logout", { cookie: one })).status === 200, "sign-out");
    const ra = await req(A.url, "GET", "/api/station", { cookie: one }), rb = await req(B.url, "GET", "/api/station", { cookie: one }), page = await req(B.url, "GET", "/", { cookie: one });
    ok(ra.status === 401 && rb.status === 401 && page.status === 307, "the copied cookie is dead on both servers after sign-out", [ra.status, rb.status, page.status]);
    ok((await req(A.url, "GET", "/api/station", { cookie: two })).status === 200, "a separate session of the same user is not affected");

    // ---- malformed input is a client error, never a 500 ----
    const nul = "a\u0000b";
    ok((await login(A.url, nul, nul)).status === 400, "NUL byte in the login is refused (400)");
    const huge = "99999999999999999999";
    const malformed = await Promise.all([
      req(A.url, "DELETE", `/api/queue/${huge}`, { cookie: admin }), req(A.url, "DELETE", "/api/schedule/2147483648", { cookie: admin }), req(A.url, "GET", `/api/announcements/${huge}/audio`, { cookie: admin }),
      req(A.url, "PATCH", `/api/requests/${huge}`, { cookie: admin, body: { from: "pending", status: "approved" } }), req(A.url, "POST", "/api/schedule", { cookie: admin, body: { announcementId: 1e308 } }),
      req(A.url, "POST", "/api/announcements", { cookie: admin, raw: "garbage", headers: { "content-type": "text/plain" } }),
      req(A.url, "POST", "/api/announcements", { cookie: admin, raw: "garbage", headers: { "content-type": "multipart/form-data; boundary=zz" } }),
    ]);
    ok(malformed.every((r) => r.status === 400), "oversized ids and non-multipart uploads give 400", malformed.map((r) => r.status));
    const filtered = await req(A.url, "GET", "/api/logs?operator=%00&action=%00&status=%00", { cookie: admin });
    ok(filtered.status === 200, "NUL in the log filters is ignored", filtered.status);

    // ---- parallel password guesses ----
    // Start from an empty sign-in allowance so earlier sections do not hide (or cause) refusals.
    const { getDb, closeDb } = await import("../src/lib/db");
    const resetLimits = async () => { await (await getDb()).run("DELETE FROM rate_hits WHERE bucket LIKE ?", "login%"); };
    await resetLimits();
    const burst = await Promise.all(Array.from({ length: 100 }, (_, i) => login(i % 2 ? B.url : A.url, "victim", "guess-" + i)));
    const checked = burst.filter((r) => r.status === 401).length;
    ok(checked >= 1 && checked <= 5, `100 parallel guesses on two servers: at most 5 passwords checked (${checked})`, checked);
    ok(burst.every((r) => r.status === 401 || r.status === 429), "every other guess is refused with 429, no 500", [...new Set(burst.map((r) => r.status))]);
    ok((await login(A.url, "bystander", PW)).status === 200, "another user can still sign in right after the burst");
    ok((await login(B.url, "victim", PW)).status === 429, "the attacked account refuses even the right password for now");

    // ---- locked-account audit flood ----
    const lockedRows = async () => (await storage.listLogs({ action: "login", status: "locked", limit: 500 })).length;
    // Make sure the account is in the locked state (not only out of attempt slots), whatever the burst recorded.
    const now = Date.now();
    for (let i = 0; i < 5; i++) await storage.recordLoginFailure("user:victim", now, { threshold: 5, baseMs: 60_000, maxMs: 900_000, resetAfterMs: 900_000 });
    for (let i = 0; i < 6; i++) await Promise.all(Array.from({ length: 25 }, (_, j) => login(j % 2 ? B.url : A.url, j % 3 ? "victim" : "VICTIM", "flood")));
    const rows = await lockedRows();
    ok(rows >= 1 && rows <= 3, `150 attempts on a locked account wrote only ${rows} audit line(s) (limit 3 per minute)`, rows);
    const other = await login(A.url, "bystander", PW);
    ok(other.status === 200, "another user can still sign in after the flood", [other.status, other.json]);

    // The window after a lock expires: the account still has no attempt slots. Hammering it must not use up everyone's allowance.
    await resetLimits();
    await (await getDb()).run("DELETE FROM login_failures WHERE subject = ?", "user:victim");
    for (let i = 0; i < 5; i++) await storage.rateHit("login-attempt:user:victim", 5, 60_000, Date.now());
    for (let i = 0; i < 70; i++) await login(A.url, "victim", "again-" + i);
    const still = await login(B.url, "bystander", PW);
    ok(still.status === 200, "70 attempts on an account with no attempt slots left do not block other users", [still.status, still.json]);

    ok(!/TypeError|Unhandled|Unexpected server error|at async/.test(A.out() + B.out()), "no stack traces in the server logs", (A.out() + B.out()).slice(-600));
    await closeDb();
  } finally {
    kill(); await sleep(300);
    await testDb.cleanup();
  }
  console.log(failed ? `${failed} of ${n} security checks FAILED` : `all ${n} security checks passed (${testDb.kind})`);
  process.exit(failed ? 1 : 0);
}
main().catch((e) => { console.error(e); kill(); process.exit(1); });
