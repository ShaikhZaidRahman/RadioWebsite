// Hostile and contract tests against REAL local `next start` processes (run `npm run build` first): npm run test:http
// The Control Room here is a FAKE one on 127.0.0.1; the real one is covered by `npm run test:control-room`.
import { spawn } from "node:child_process";
import fs from "node:fs"; import http from "node:http"; import os from "node:os"; import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "site-http-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [];
const stop = () => kids.forEach(k => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });

let port = 5100 + Math.floor(Math.random() * 400);
async function serve(env = {}) {
  const p = port++, data = fs.mkdtempSync(path.join(tmp, "data-")), log = path.join(data, "server.log");
  const out = fs.openSync(log, "a");
  const base = { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" };
  for (const k of ["CONTROL_ROOM_API_URL", "CONTROL_ROOM_API_KEY", "TRUST_PROXY", "SONG_REQUESTS_PER_VISITOR", "SONG_REQUESTS_TOTAL", "SONG_REQUESTS_DAILY_TOTAL", "SONG_REQUESTS_DAY_TIMEZONE"]) base[k] = ""; // beat any .env file
  base.SONG_REQUESTS_TOTAL = "60"; base.SONG_REQUESTS_WINDOW_SECONDS = "600"; base.SONG_REQUESTS_PER_VISITOR = "3"; base.SONG_REQUESTS_DAILY_TOTAL = "100000"; // the limits these checks were written for; the shipped defaults are now 1 per visitor per 5 minutes and 100 per day (see rate-limit.test.mjs)
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(p), "-H", "127.0.0.1"], { env: { ...base, DEMO_DATA_DIR: data, ...env }, detached: true, stdio: ["ignore", out, out] });
  kids.push(c);
  const url = `http://127.0.0.1:${p}`;
  for (let i = 0; ; i++) {
    try { if ((await fetch(url + "/request")).status === 200) break; } catch { /* not up */ }
    if (i > 100) throw new Error("server did not start: " + fs.readFileSync(log, "utf8"));
    await sleep(300);
  }
  const file = path.join(data, "requests.json");
  return { url, port: p, file, log: () => fs.readFileSync(log, "utf8"), stored: () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return []; } } };
}
const song = (title = "Song") => ({ title, artist: "Artist", name: "", message: "", email: "listener@gmail.com", website: "" });
async function send(s, body = song(), headers = {}) {
  const r = await fetch(s.url + "/api/song-requests", { method: "POST", headers: { "content-type": "application/json", ...headers }, body: typeof body === "string" ? body : JSON.stringify(body) });
  return { status: r.status, json: await r.json().catch(() => null) };
}
const many = (count, f) => Promise.all(Array.from({ length: count }, (_, i) => f(i)));
const tally = rs => rs.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
/** Writes part of a body and never finishes; reports the status if the server answers anyway. */
const unfinished = (s, headers, chunk) => new Promise(resolve => {
  const r = http.request({ host: "127.0.0.1", port: s.port, path: "/api/song-requests", method: "POST", headers });
  const t = setTimeout(() => { r.destroy(); resolve(0); }, 5000);
  r.on("response", res => { clearTimeout(t); res.resume(); resolve(res.statusCode); r.destroy(); });
  r.on("error", () => { /* reset after the reply */ });
  r.write(chunk);
});

try {
  // 1. Control Room contract
  const seen = []; let reply = 201;
  const cr = http.createServer((req, res) => { let b = ""; req.on("data", d => b += d); req.on("end", () => { seen.push({ url: req.url, auth: req.headers.authorization, body: JSON.parse(b) }); res.writeHead(reply, { "content-type": "application/json" }); res.end(JSON.stringify(reply === 201 ? { id: 7, status: "pending" } : { error: "x" })); }); });
  await new Promise(r => cr.listen(0, "127.0.0.1", r));
  const KEY = "k".repeat(64);
  const fwd = await serve({ CONTROL_ROOM_API_URL: `http://127.0.0.1:${cr.address().port}/api/website/`, CONTROL_ROOM_API_KEY: KEY, TRUST_PROXY: "true", SONG_REQUESTS_PER_VISITOR: "50" });
  const sent = await send(fwd, { ...song("Forwarded"), email: "a@b.co", message: "hi" }, { "x-forwarded-for": "203.0.113.9" });
  ok(sent.status === 201 && sent.json.id === "7" && sent.json.demo === false, "1: request is forwarded and the Control Room id returned", sent);
  const got = seen[0];
  ok(got?.url === "/api/website/public/song-requests" && got.auth === `Bearer ${KEY}` && got.body.title === "Forwarded" && got.body.contact === "a@b.co", "1: path, bearer token and fields match the contract", got);
  ok(/^[0-9a-f]{32}$/.test(got?.body.clientId) && !JSON.stringify(got.body).includes("203.0.113.9"), "1: a hashed clientId is sent, never the visitor's address", got?.body);
  ok(!("website" in got.body), "1: the honeypot field is not forwarded");
  for (const [code, want] of [[401, 502], [503, 502], [429, 429]]) { reply = code; const r = await send(fwd); ok(r.status === want && r.json.ok === false, `1: Control Room ${code} gives ${want}`, r); }
  await new Promise(r => { cr.closeAllConnections(); cr.close(r); });
  ok((await send(fwd)).status === 502, "1: unreachable Control Room gives 502");
  ok(fwd.stored().length === 0, "1: nothing is written to the demo store when a Control Room is configured");
  ok(!fwd.log().includes("a@b.co") && !fwd.log().includes(KEY), "1: contact details and token are not logged");

  // 2. Rate limit and X-Forwarded-For
  const open = await serve({ SONG_REQUESTS_TOTAL: "5" });
  const spoof = tally(await many(60, i => send(open, song(), { "x-forwarded-for": `10.0.${i}.1` })));
  ok(spoof[201] === 5 && spoof[429] === 55, "2: without TRUST_PROXY, 60 made-up addresses get only the total limit (5)", spoof);
  const proxy = await serve({ TRUST_PROXY: "true" });
  const faked = tally(await many(20, i => send(proxy, song(), { "x-forwarded-for": `10.1.${i}.1, 198.51.100.7` })));
  ok(faked[201] === 3 && faked[429] === 17, "2: behind a proxy only the last address counts: 20 parallel requests, 3 accepted", faked);
  ok((await send(proxy, song(), { "x-forwarded-for": "198.51.100.8" })).status === 201, "2: a different visitor is still accepted");
  const capped = await serve({ TRUST_PROXY: "true", SONG_REQUESTS_TOTAL: "4" });
  const flood = tally(await many(30, i => send(capped, song(), { "x-forwarded-for": `192.0.2.${i}` })));
  ok(flood[201] === 4, "2: the total limit also applies to many real addresses", flood);

  // 3. Body size
  const size = await serve();
  const huge = JSON.stringify({ ...song(), pad: "x".repeat(6000) });
  ok((await send(size, huge)).status === 413, "3: a 6 KB body is refused (413)");
  const j = { "content-type": "application/json" };
  ok(await unfinished(size, { ...j, "transfer-encoding": "chunked" }, Buffer.alloc(64 * 1024, 97)) === 413, "3: a chunked body is refused as soon as it passes 5 KB");
  ok(await unfinished(size, { ...j, "content-length": String(20e6) }, Buffer.from("{")) === 413, "3: a declared 20 MB body is refused before it is read");
  const chunks = async function* () { for (let i = 0; i < 320; i++) yield Buffer.alloc(64 * 1024, 97); };
  const twenty = await fetch(size.url + "/api/song-requests", { method: "POST", headers: j, body: ReadableStream.from(chunks()), duplex: "half" }).then(r => r.status).catch(() => "reset");
  ok(twenty === 413 || twenty === "reset", "3: a complete 20 MB chunked body is not accepted", twenty);
  ok(size.stored().length === 0, "3: nothing oversized was stored");
  const hindi = await send(size, { ...song("क".repeat(120)), artist: "ख".repeat(120), message: "ग".repeat(300), name: "घ".repeat(40) });
  ok(hindi.status === 201, "3: the longest valid non-Latin request still fits", hindi);

  // 4. Parallel writes
  const store = await serve({ SONG_REQUESTS_TOTAL: "500" });
  const rs = await many(80, i => send(store, song(`p${i}`)));
  const titles = new Set(store.stored().map(r => r.title));
  ok(rs.every(r => r.status === 201) && store.stored().length === 80 && titles.size === 80, "4: 80 parallel requests are all in the file", { codes: tally(rs), stored: store.stored().length });
  fs.writeFileSync(store.file, "[{damaged");
  const broken = await send(store);
  ok(broken.status === 502 && fs.readFileSync(store.file, "utf8") === "[{damaged", "4: a damaged store is reported, never overwritten", broken);
  fs.writeFileSync(store.file, "[]");
  ok((await send(store)).status === 201 && store.stored().length === 1, "4: writing works again once the file is repaired");

  // 5. Headers
  for (const p of ["/", "/request", "/api/song-requests", "/shows/nope"]) {
    const h = (await fetch(size.url + p)).headers;
    ok(h.get("x-frame-options") === "DENY" && h.get("x-content-type-options") === "nosniff" && h.get("referrer-policy") === "strict-origin-when-cross-origin"
      && /frame-ancestors 'none'/.test(h.get("content-security-policy") || "") && !!h.get("strict-transport-security") && !h.get("x-powered-by") && !h.get("access-control-allow-origin"), `5: security headers on ${p}, no X-Powered-By, no CORS`);
  }

  // 6. Cross-site posts
  const x = await serve({ SONG_REQUESTS_TOTAL: "50", NEXT_PUBLIC_SITE_URL: "https://radio.example.edu" });
  const body = JSON.stringify(song("xsite"));
  ok((await send(x, body, { "content-type": "text/plain", origin: "https://evil.example" })).status === 403, "6: cross-site text/plain POST is refused (403)");
  ok((await send(x, body, { "content-type": "text/plain" })).status === 415, "6: text/plain is refused even without an Origin (415)");
  ok((await send(x, body, { "content-type": "application/x-www-form-urlencoded" })).status === 415, "6: a form encoding is refused (415)");
  for (const origin of ["https://evil.example", "null", "junk"]) ok((await send(x, body, { origin })).status === 403, `6: Origin '${origin}' is refused (403)`);
  ok((await send(x, body, { "sec-fetch-site": "cross-site" })).status === 403, "6: a request the browser marks cross-site is refused");
  const pre = await fetch(x.url + "/api/song-requests", { method: "OPTIONS", headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
  ok(!pre.headers.get("access-control-allow-origin"), "6: a preflight gets no CORS permission");
  ok(x.stored().length === 0, "6: none of the refused posts was stored");
  ok((await send(x, body, { origin: x.url, "content-type": "application/json; charset=utf-8" })).status === 201, "6: the site's own form is accepted");

  // 7. Dependencies (offline check; `npm audit` is the live one)
  const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8")).packages;
  const postcss = Object.entries(lock).filter(([k]) => /(^|\/)node_modules\/postcss$/.test(k)).map(([, v]) => v.version);
  const atLeast = v => { const [a, b, c] = v.split(".").map(Number); return a > 8 || (a === 8 && (b > 5 || (b === 5 && c >= 23))); };
  ok(postcss.length > 0 && postcss.every(atLeast), "7: every locked postcss copy is 8.5.23 or newer", postcss);

  // Unknown ids
  for (const p of ["/shows/nope", "/rjs/nope", "/podcasts/nope"]) { const s = (await fetch(size.url + p)).status; ok(s === 404, `unknown id ${p} answers 404`, s); }
  for (const p of ["/shows/night-shift", "/rjs/rohan", "/podcasts/e1"]) { const s = (await fetch(size.url + p)).status; ok(s === 200, `known ${p} still answers 200`, s); }
  for (const p of ["/.env", "/.env.local", "/data/requests.json", "/package.json"]) ok((await fetch(size.url + p)).status === 404, `${p} is not served`);
} catch (e) { failed++; console.error(e); } finally { stop(); await sleep(300); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} of ${n} checks FAILED` : `all ${n} website HTTP checks passed`);
process.exit(failed ? 1 : 0);
