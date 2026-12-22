// Cache audit against a REAL `next start` (run `npm run build` first): npm run test:cache
// What is cached where: /api/now-playing (server cache, upstream calls, failure backoff), /api/image (max-age 60), pages and /schedule
// (force-dynamic: never publicly cacheable, a fresh CSP nonce on every response), /api/song-requests (never cached, in-memory limiter).
// AzuraCast and the Control Room here are FAKES on 127.0.0.1.
import { spawn } from "node:child_process"; import fs from "node:fs"; import http from "node:http"; import os from "node:os"; import path from "node:path";
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cache-audit-")); const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0; const ok = (c, m, info) => { if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = []; const stop = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
process.on("exit", stop);
let port = 5600 + Math.floor(Math.random() * 300);
async function serve(env = {}) {
  const p = port++, data = fs.mkdtempSync(path.join(tmp, "data-")), log = path.join(data, "server.log"), out = fs.openSync(log, "a");
  const base = { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1" };
  for (const k of ["CONTROL_ROOM_API_URL", "CONTROL_ROOM_API_KEY", "CONTROL_ROOM_READ_KEY", "TRUST_PROXY", "SONG_REQUESTS_PER_VISITOR", "SONG_REQUESTS_TOTAL", "SONG_REQUESTS_DAILY_TOTAL", "SONG_REQUESTS_DAY_TIMEZONE", "SONG_REQUESTS_WINDOW_SECONDS", "AZURACAST_INTERNAL_URL"]) base[k] = "";
  for (const k of ["NOWPLAYING_CACHE_SECONDS", "NOWPLAYING_STALE_SECONDS"]) delete base[k];
  const c = spawn(path.resolve("node_modules/.bin/next"), ["start", "-p", String(p), "-H", "127.0.0.1"], { env: { ...base, DEMO_DATA_DIR: data, NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${p}`, ...env }, detached: true, stdio: ["ignore", out, out] });
  kids.push(c); const url = `http://127.0.0.1:${p}`;
  for (let i = 0; ; i++) { try { if ((await fetch(url + "/request")).status === 200) break; } catch { /* not up */ } if (i > 100) throw new Error("server did not start: " + fs.readFileSync(log, "utf8")); await sleep(300); }
  return { url, port: p, log: () => fs.readFileSync(log, "utf8") };
}
const listen = (handler) => new Promise((r) => { const s = http.createServer(handler); s.listen(0, "127.0.0.1", () => r(s)); });
const NP = JSON.stringify({ is_online: true, live: { is_live: false }, now_playing: { song: { title: "Mock Song", artist: "Mock Artist" } }, song_history: [] });
const cc = (r) => r.headers.get("cache-control") || "";
const publiclyCacheable = (v) => /(^|,\s*)(public|s-maxage|immutable)\b/i.test(v) || (/max-age=([1-9]\d*)/i.test(v) && !/(private|no-store|no-cache)/i.test(v));

try {
  // ---- 1. /api/now-playing: header, one upstream call for many browsers
  let mock = { hits: 0, mode: "ok", delay: 0 };
  const az = await listen((req, res) => { if (req.url !== "/api/nowplaying/st") { res.writeHead(404).end(); return; } mock.hits++;
    setTimeout(() => { if (mock.mode === "fail") res.writeHead(500).end("down"); else if (mock.mode === "ok") res.writeHead(200, { "content-type": "application/json" }).end(NP); /* "hang": never answers */ }, mock.delay); });
  const s1 = await serve({ AZURACAST_INTERNAL_URL: `http://127.0.0.1:${az.address().port}`, NEXT_PUBLIC_AZURACAST_STATION_ID: "st", NOWPLAYING_CACHE_SECONDS: "8" });
  const rs = await Promise.all(Array.from({ length: 25 }, () => fetch(s1.url + "/api/now-playing")));
  ok(rs.every((r) => r.status === 200), "1: 25 parallel now-playing requests answer 200");
  ok(mock.hits === 1, "1: 25 parallel browsers cost ONE AzuraCast request (8 s server cache)", mock.hits);
  ok(/public, max-age=3, stale-while-revalidate=5/.test(cc(rs[0])), "1: now-playing Cache-Control is public, max-age=3, stale-while-revalidate=5 (server 8 s + at most 8 s in a shared cache)", cc(rs[0]));
  ok(/default-src 'none'/.test(rs[0].headers.get("content-security-policy") || ""), "1: API responses carry the fixed no-content CSP");
  const r2 = await fetch(s1.url + "/api/now-playing"); ok(mock.hits === 1 && r2.headers.get("x-nowplaying-stale") === "0", "1: a later request inside the cache window is a cache hit", mock.hits);

  // ---- 2. failure backoff: while AzuraCast is down, requests must not hit it back to back nor wait for it
  const az2 = await listen((req, res) => { mock2.hits++; setTimeout(() => { if (mock2.mode === "fail") res.writeHead(500).end("down"); else if (mock2.mode === "ok") res.writeHead(200, { "content-type": "application/json" }).end(NP); }, 0); });
  const mock2 = { hits: 0, mode: "ok" };
  const s2 = await serve({ AZURACAST_INTERNAL_URL: `http://127.0.0.1:${az2.address().port}`, NEXT_PUBLIC_AZURACAST_STATION_ID: "st", NOWPLAYING_CACHE_SECONDS: "1" });
  await fetch(s2.url + "/api/now-playing"); await sleep(1300); mock2.hits = 0; mock2.mode = "fail";
  const t0 = Date.now(); let stale200 = 0; for (let i = 0; i < 30; i++) { const r = await fetch(s2.url + "/api/now-playing"); if (r.status === 200 && r.headers.get("x-nowplaying-stale") === "1") stale200++; await sleep(100); }
  ok(stale200 === 30, "2: during the outage every request is answered from the stale copy (200, X-NowPlaying-Stale 1)", stale200);
  ok(mock2.hits <= 5, `2: 30 requests in ${Date.now() - t0} ms during an outage reached AzuraCast at most 5 times (backoff)`, mock2.hits);
  mock2.mode = "ok"; await sleep(1400); const back = await fetch(s2.url + "/api/now-playing"); await sleep(50);
  ok(back.status === 200 && back.headers.get("x-nowplaying-stale") === "0", "2: after AzuraCast returns, the next request after the backoff is fresh again", [back.status, back.headers.get("x-nowplaying-stale")]);
  // a hanging AzuraCast: the first request may wait for the 4 s timeout, the ones after it must not
  const az3 = await listen((req) => { mock3.hits++; if (mock3.ok) req.socket && (req.socket.destroyed || null); }); const mock3 = { hits: 0, ok: false }; // never answers
  const s3 = await serve({ AZURACAST_INTERNAL_URL: `http://127.0.0.1:${az3.address().port}`, NEXT_PUBLIC_AZURACAST_STATION_ID: "st", NOWPLAYING_CACHE_SECONDS: "8" });
  const a = Date.now(); const first = await fetch(s3.url + "/api/now-playing"); const dtFirst = Date.now() - a; await first.text();
  const b = Date.now(); const later = await Promise.all(Array.from({ length: 10 }, () => fetch(s3.url + "/api/now-playing"))); const dtLater = Date.now() - b;
  ok(first.status === 502 && dtFirst < 6000, "2: nothing cached and AzuraCast hanging: 502 after the 4 s timeout", [first.status, dtFirst]);
  ok(later.every((r) => r.status === 502) && dtLater < 1500 && mock3.hits === 1, "2: the next 10 requests answer 502 at once and do not call the hanging AzuraCast again", [dtLater, mock3.hits]);
  ok(/no-store/.test(cc(first)), "2: the 502 is no-store");

  // ---- 3. pages: force-dynamic, never publicly cacheable, fresh CSP nonce per response, nonce on the scripts
  const pages = ["/", "/schedule", "/listen", "/request", "/about", "/podcasts", "/rjs", "/shows"];
  const nonces = new Set();
  for (const p of pages) {
    const r = await fetch(s1.url + p); const html = await r.text(); const csp = r.headers.get("content-security-policy") || ""; const n = /'nonce-([^']+)'/.exec(csp)?.[1];
    if (r.status === 404) { ok(true, `3: ${p} does not exist in this build (skipped)`); continue; }
    ok(r.status === 200 && !publiclyCacheable(cc(r)), `3: ${p} is not publicly cacheable`, [r.status, cc(r)]);
    ok(!!n && /script-src 'self' 'nonce-[^']+' 'strict-dynamic'/.test(csp) && !/script-src[^;]*unsafe-inline/.test(csp), `3: ${p} has a nonce CSP without unsafe-inline`, csp);
    ok(!!n && html.includes(`nonce="${n}"`), `3: ${p} puts that nonce on its scripts`);
    ok(!!n && !nonces.has(n), `3: ${p} nonce differs from every earlier response`); if (n) nonces.add(n);
  }
  const sched = await fetch(s1.url + "/schedule"); await sched.text(); ok(/no-store|no-cache|private/.test(cc(sched)), "3: /schedule is force-dynamic (no-store / private)", cc(sched));
  // ---- 4. a page asked WITH prefetch headers must still carry the CSP (a shared cache might keep that copy)
  for (const h of [{ "next-router-prefetch": "1" }, { purpose: "prefetch" }, { "next-router-prefetch": "1", purpose: "prefetch", rsc: "1" }]) {
    const r = await fetch(s1.url + "/schedule", { headers: h }); await r.text();
    ok((r.headers.get("content-security-policy") || "").includes("nonce-"), `4: /schedule with ${JSON.stringify(h)} still has the nonce CSP`, r.headers.get("content-security-policy"));
  }

  // ---- 5. /api/image: max-age 60 on success, no-store on every failure
  const HEX = "a".repeat(32);
  const crm = await listen((req, res) => { if (req.headers.authorization !== "Bearer rk") { res.writeHead(401).end(); return; }
    if (req.url === `/images/${HEX}.png`) res.writeHead(200, { "content-type": "image/png" }).end(Buffer.from("89504e470d0a1a0a", "hex"));
    else if (req.url === `/images/${"b".repeat(32)}.png`) res.writeHead(200, { "content-type": "text/html" }).end("x"); else res.writeHead(404).end(); });
  const s5 = await serve({ CONTROL_ROOM_API_URL: `http://127.0.0.1:${crm.address().port}/api/website/`.replace("/api/website/", ""), CONTROL_ROOM_READ_KEY: "rk" });
  const img = await fetch(`${s5.url}/api/image/${HEX}.png`); await img.arrayBuffer();
  ok(img.status === 200 && cc(img) === "public, max-age=60" && img.headers.get("content-type") === "image/png", "5: /api/image success: public, max-age=60", [img.status, cc(img)]);
  for (const [name, why] of [[`${"b".repeat(32)}.png`, "wrong content type"], [`${"c".repeat(32)}.png`, "unknown picture"], ["..%2Fsecret.png", "bad name"]]) { const r = await fetch(`${s5.url}/api/image/${name}`); await r.arrayBuffer(); ok(r.status >= 400 && /no-store/.test(cc(r)), `5: /api/image ${why}: error answer is no-store`, [r.status, cc(r)]); }

  // ---- 6. /api/song-requests: never cached; the in-memory limiter answers 429 (per process, not shared between instances)
  const s6 = await serve({ SONG_REQUESTS_TOTAL: "3", SONG_REQUESTS_PER_VISITOR: "50" });
  const song = (t) => JSON.stringify({ title: t, artist: "A", name: "", message: "", email: "l@gmail.com", website: "" }); const codes = [], ccs = [];
  for (let i = 0; i < 5; i++) { const r = await fetch(s6.url + "/api/song-requests", { method: "POST", headers: { "content-type": "application/json", origin: s6.url }, body: song("S" + i) }); await r.text(); codes.push(r.status); ccs.push(cc(r)); }
  ok(codes.slice(0, 3).every((c) => c === 201) && codes.slice(3).every((c) => c === 429), "6: SONG_REQUESTS_TOTAL=3 allows 3 requests then answers 429", codes);
  ok(ccs.every((v) => !publiclyCacheable(v)), "6: song-request answers (201 and 429) are never publicly cacheable", ccs);
  const get = await fetch(s6.url + "/api/song-requests"); await get.text(); ok(get.status === 405 && !publiclyCacheable(cc(get)), "6: GET on the POST-only route is 405 and not cacheable", [get.status, cc(get)]);
  // 6b. the shipped default: 1 accepted request per visitor per 5 minutes (no address known here, so all visitors share one bucket)
  const s6b = await serve({}); const codes6b = [];
  for (let i = 0; i < 3; i++) { const r = await fetch(s6b.url + "/api/song-requests", { method: "POST", headers: { "content-type": "application/json", origin: s6b.url }, body: song("D" + i) }); await r.text(); codes6b.push(r.status); }
  ok(codes6b[0] === 201 && codes6b[1] === 429 && codes6b[2] === 429, "6b: default (no SONG_REQUESTS_* set, no TRUST_PROXY) accepts 1 request, then answers 429", codes6b);
  // 6c. daily cap: with SONG_REQUESTS_DAILY_TOTAL=2 the third request of the day gets 429 with the "top N of the day" message, even for a new visitor
  const s6c = await serve({ SONG_REQUESTS_DAILY_TOTAL: "2", SONG_REQUESTS_PER_VISITOR: "50", TRUST_PROXY: "true" }); const codes6c = []; let msg6c = "";
  for (let i = 0; i < 3; i++) { const r = await fetch(s6c.url + "/api/song-requests", { method: "POST", headers: { "content-type": "application/json", origin: s6c.url, "x-forwarded-for": "203.0.113." + (10 + i) }, body: song("E" + i) }); const j = await r.json(); codes6c.push(r.status); msg6c = j.error || msg6c; }
  ok(codes6c[0] === 201 && codes6c[1] === 201 && codes6c[2] === 429, "6c: SONG_REQUESTS_DAILY_TOTAL=2 accepts 2 requests (different visitors), then answers 429", codes6c);
  ok(/top 2 requests of the day/.test(msg6c) && /tomorrow/.test(msg6c), "6c: the daily-cap answer says the RJ accepts only the top N requests of the day", msg6c);
  // 6d. one visitor (known address): the second request within 5 minutes gets 429, another visitor is accepted
  const s6d = await serve({ TRUST_PROXY: "true" }); const codes6d = [];
  for (const ip of ["198.51.100.1", "198.51.100.1", "198.51.100.2"]) { const r = await fetch(s6d.url + "/api/song-requests", { method: "POST", headers: { "content-type": "application/json", origin: s6d.url, "x-forwarded-for": ip }, body: song("F" + codes6d.length) }); await r.text(); codes6d.push(r.status); }
  ok(codes6d[0] === 201 && codes6d[1] === 429 && codes6d[2] === 201, "6d: default with TRUST_PROXY: the same visitor gets 429 on the second request, a different visitor is accepted", codes6d);
  for (const s of [az, az2, az3, crm]) { s.closeAllConnections?.(); s.close(); }
} catch (e) { failed++; console.log("FAIL - test crashed:", e?.stack || e); }
stop(); fs.rmSync(tmp, { recursive: true, force: true });
console.log(failed ? `\n${failed} FAILED` : "\nCACHE AUDIT OK"); process.exit(failed ? 1 : 0);
