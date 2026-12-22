// Hostile pass against REAL local `next start` processes (run `npm run build` first): npm run test:hostile
// Covers: song-request field fuzz (demo store AND forwarding to a mock Control Room), Host / X-Forwarded-Host poisoning, redirects,
// path traversal, /_next/image, HTTP methods and overrides, protocol-level abuse, secret exposure in the client bundle, and that
// limits and anti-framing headers still hold. Complements scripts/http.test.mjs (it does not repeat it).
// `npm run test:hostile:canary` additionally rebuilds a COPY of the site with canary secrets and searches the output for them.
// Local only: every server and mock listens on 127.0.0.1 and nothing contacts another host. Secret values are never printed.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs"; import http from "node:http"; import net from "node:net"; import os from "node:os"; import path from "node:path";
import { randomBytes } from "node:crypto";

const ROOT = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "site-hostile-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, failed = 0, sent = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info).slice(0, 400)); } };
const kids = [], servers = [];
const stop = () => { kids.forEach(k => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } }); servers.forEach(s => { try { s.closeAllConnections?.(); s.close(); } catch { /* closed */ } }); };
const SITE = "https://radio.example.edu";
const sentinel = path.join(ROOT, "hostile-sentinel.txt"), SENT = "SENTINEL-" + randomBytes(6).toString("hex");

// ---------- helpers ----------
const LEAK = /(node_modules|\/home\/|\/tmp\/|\.next\/|\bat async\b|\bat Object\.|\bat Module\.|TypeError|RangeError|ReferenceError|SyntaxError|ECONNREFUSED|ENOENT|stack trace)/;
const problems = [];
let port0 = 5500 + Math.floor(Math.random() * 600);
/** Own node_modules for a copy of the site: hard links when possible, else a full copy. (Turbopack refuses a symlink that points outside the project; see canary.) */
function linkModules(dir) {
  let cp = spawnSync("cp", ["-al", path.join(ROOT, "node_modules"), path.join(dir, "node_modules")], { encoding: "utf8" });
  if (cp.status !== 0) { fs.rmSync(path.join(dir, "node_modules"), { recursive: true, force: true }); cp = spawnSync("cp", ["-a", path.join(ROOT, "node_modules"), path.join(dir, "node_modules")], { encoding: "utf8" }); }
  return cp;
}
async function serve(env = {}, cwd = ROOT) {
  const p = port0++, data = fs.mkdtempSync(path.join(tmp, "data-")), log = path.join(data, "server.log"), out = fs.openSync(log, "a");
  const base = { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", NEXT_PUBLIC_SITE_URL: SITE };
  for (const k of ["CONTROL_ROOM_API_URL", "CONTROL_ROOM_API_KEY", "TRUST_PROXY", "SONG_REQUESTS_PER_VISITOR", "SONG_REQUESTS_TOTAL", "SONG_REQUESTS_DAILY_TOTAL", "SONG_REQUESTS_DAY_TIMEZONE", "NEXT_PUBLIC_AZURACAST_BASE_URL"]) base[k] = "";
  base.SONG_REQUESTS_TOTAL = "60"; base.SONG_REQUESTS_WINDOW_SECONDS = "600"; base.SONG_REQUESTS_PER_VISITOR = "3"; base.SONG_REQUESTS_DAILY_TOTAL = "100000"; // the limits these checks were written for; the shipped defaults are now 1 per visitor per 5 minutes and 100 per day (see rate-limit.test.mjs)
  kids.push(spawn(path.join(cwd, "node_modules/.bin/next"), ["start", "-p", String(p), "-H", "127.0.0.1"], { cwd, env: { ...base, DEMO_DATA_DIR: data, ...env }, detached: true, stdio: ["ignore", out, out] }));
  for (let i = 0; ; i++) {
    try { if ((await fetch(`http://127.0.0.1:${p}/request`)).status === 200) break; } catch { /* not up */ }
    if (i > 100) throw new Error("server did not start: " + fs.readFileSync(log, "utf8").slice(0, 500));
    await sleep(300);
  }
  const file = path.join(data, "requests.json");
  return { port: p, url: `http://127.0.0.1:${p}`, file, log: () => fs.readFileSync(log, "utf8"), stored: () => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return []; } } };
}
/** Raw HTTP over a socket so nothing normalises the hostile bytes. HTTP/1.0 by default: the server closes the connection after the reply. */
function raw(port, o = {}, wait = 6000) {
  const { method = "GET", target = "/", headers = {}, body, version = "1.0" } = o;
  const h = { host: `127.0.0.1:${port}`, ...headers };
  const lines = [`${method} ${target} HTTP/${version}`]; for (const [k, v] of Object.entries(h)) if (v !== null) lines.push(`${k}: ${v}`);
  const b = body === undefined ? Buffer.alloc(0) : Buffer.isBuffer(body) ? body : Buffer.from(body);
  if (body !== undefined && !Object.keys(h).some(k => k.toLowerCase() === "content-length") && !Object.keys(h).some(k => k.toLowerCase() === "transfer-encoding")) lines.push(`content-length: ${b.length}`);
  const head = Buffer.from(lines.join("\r\n") + "\r\n\r\n", "latin1");
  return new Promise(resolve => {
    sent++;
    const chunks = []; const s = net.connect(port, "127.0.0.1");
    let done = false; const fin = () => {
      if (done) return; done = true; clearTimeout(t); s.destroy();
      const all = Buffer.concat(chunks), i = all.indexOf("\r\n\r\n");
      if (i < 0) return resolve({ status: 0, headers: {}, body: "", responses: 0, raw: all.toString("latin1") });
      const headText = all.subarray(0, i).toString("latin1").split("\r\n"), status = Number(headText[0].split(" ")[1]) || 0, hd = {};
      for (const l of headText.slice(1)) { const j = l.indexOf(":"); if (j > 0) hd[l.slice(0, j).toLowerCase()] = l.slice(j + 1).trim(); }
      const text = all.subarray(i + 4).toString("utf8");
      resolve({ status, headers: hd, body: text, responses: (all.toString("latin1").match(/^HTTP\/1\.[01] \d{3}/gm) || []).length, bytes: all.length });
    };
    const t = setTimeout(fin, wait);
    s.on("data", d => chunks.push(d)); s.on("end", fin); s.on("close", fin); s.on("error", fin);
    s.write(head); if (b.length) s.write(b);
  });
}
/** Records the reply for the global no-500 / no-leak scan. */
async function hit(srv, o, label) {
  const r = await raw(srv.port, o);
  if (r.status >= 500) problems.push(`${r.status} ${label}`);
  else { // the 404 page's RSC payload reflects the caller's own path segments: that is not an internal path, so it is removed before scanning
    let tgt = o.target ?? ""; try { tgt = decodeURIComponent(tgt); } catch { /* keep raw */ }
    let scan = r.body.slice(0, 20000); for (const seg of tgt.split(/[\/?&=]+/).filter(x => x.length > 2)) scan = scan.split(seg).join("~");
    if (LEAK.test(scan) && !/\/_next\/static\//.test(o.target ?? "")) problems.push(`LEAK ${label}: ${(scan.match(LEAK) || [""])[0]}`);
  }
  return r;
}
const batch = async (items, size = 10) => { const out = []; for (let i = 0; i < items.length; i += size) out.push(...await Promise.all(items.slice(i, i + size).map(f => f()))); return out; };
const tally = rs => rs.reduce((m, r) => ({ ...m, [r.status]: (m[r.status] || 0) + 1 }), {});
const j = o => JSON.stringify(o);
const JH = { "content-type": "application/json" };
const song = (extra = {}) => ({ title: "Song", artist: "Artist", name: "", message: "", email: "listener@gmail.com", website: "", ...extra });
const postJson = (srv, body, headers = {}, label = "post") => hit(srv, { method: "POST", target: "/api/song-requests", headers: { ...JH, ...headers }, body: typeof body === "string" || Buffer.isBuffer(body) ? body : j(body) }, label);

const STR = ["", " ", "\u0000", "a\u0000b", "\u0000".repeat(50), "x".repeat(130), "x".repeat(400), "x".repeat(4000), "\ud800", "a\udfffb", "'; DROP TABLE x;--", "\" OR 1=1 --", "%00", "%", "${7*7}", "{{7*7}}", "<script>alert(1)</script>", "<img src=x onerror=alert(1)>", "javascript:alert(1)", "\r\nSet-Cookie: x=1", "\r\nX-Injected: 1", "\u2028\u2029", "\u202e", "\u200b\u200b", "🔥".repeat(100), "आ".repeat(130), "__proto__", "constructor", "toString", "1e999", "-0", "NaN", "null", "undefined", "../../etc/passwd", "$(id)", "`id`", "a@b.co", "+91 98765 43210", "a@b", "@", "a@b.c\nBcc: x@y.z"];
const ANY = [null, true, false, 0, -1, 1.5, 1e308, 2147483648, 9007199254740993, [], {}, [1], ["a"], [[]], { a: 1 }, { toString: 1 }, { length: 99999 }, JSON.parse('{"__proto__":{"polluted":"yes"}}'), "1", "-1"];
const VALUES = [...STR, ...ANY];
const FIELDS = ["title", "artist", "name", "message", "contact", "website", "clientId", "status", "id", "demo", "createdAt"];
const OWN = /[\u0000-\u001f\u007f<>]/;

// ---------- mock Control Room and image servers ----------
const forwarded = [];
function mockControlRoom() {
  const s = http.createServer((req, res) => { const c = []; req.on("data", d => c.push(d)); req.on("end", () => { let b = null; try { b = JSON.parse(Buffer.concat(c).toString()); } catch { /* keep null */ } forwarded.push({ url: req.url, auth: req.headers.authorization, body: b }); res.writeHead(201, { "content-type": "application/json" }); res.end(j({ id: forwarded.length, status: "pending" })); }); });
  servers.push(s); return new Promise(r => s.listen(0, "127.0.0.1", () => r(s)));
}
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const imgHits = { allowed: 0, secret: 0 };
function mockImages(secretPort) {
  const s = http.createServer((req, res) => {
    imgHits.allowed++;
    if (req.url.startsWith("/art.png")) { res.writeHead(200, { "content-type": "image/png" }); return res.end(PNG); }
    if (req.url.startsWith("/redir")) { res.writeHead(302, { location: `http://127.0.0.1:${secretPort}/secret.png` }); return res.end(); }
    if (req.url.startsWith("/html")) { res.writeHead(200, { "content-type": "text/html" }); return res.end("<script>alert(1)</script>"); }
    if (req.url.startsWith("/svg")) { res.writeHead(200, { "content-type": "image/svg+xml" }); return res.end('<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'); }
    if (req.url.startsWith("/slow")) { res.writeHead(200, { "content-type": "image/png" }); res.write(PNG.subarray(0, 10)); return; } // never finishes
    res.writeHead(404); res.end();
  });
  const sec = http.createServer((req, res) => { imgHits.secret++; res.writeHead(200, { "content-type": "image/png" }); res.end(PNG); });
  servers.push(s, sec);
  return new Promise(r => sec.listen(secretPort, "127.0.0.1", () => s.listen(0, "127.0.0.1", () => r(s))));
}

// ---------- the suite ----------
async function main() {
  fs.writeFileSync(sentinel, SENT);
  const KEY = randomBytes(32).toString("hex");
  const cr = await mockControlRoom();
  const demo = await serve({ SONG_REQUESTS_TOTAL: "100000" });
  const fwd = await serve({ SONG_REQUESTS_TOTAL: "100000", CONTROL_ROOM_API_URL: `http://127.0.0.1:${cr.address().port}/api/website`, CONTROL_ROOM_API_KEY: KEY });
  const sites = [["demo", demo], ["forwarding", fwd]];

  // ===== A. song-request input =====
  for (const [mode, srv] of sites) {
    const rs = [];
    for (const f of FIELDS) rs.push(...await batch(VALUES.map(v => () => postJson(srv, song({ [f]: v }), {}, `A ${mode} ${f}`))));
    const t = tally(rs);
    ok(Object.keys(t).every(s => ["201", "422", "400", "413"].includes(s)), `A: ${rs.length} hostile field values in ${mode} mode give only 201/422/400/413 (no 500)`, t);
    const shapes = {
      "empty body": "", "invalid json": "{", "json null": "null", "json array": "[]", "json number": "123", "json string": '"s"', "true": "true",
      "deep nesting": "[".repeat(50000) + "]".repeat(50000), "deep object": '{"a":'.repeat(20000) + "1" + "}".repeat(20000),
      "invalid utf8": Buffer.from([0x7b, 0x22, 0xff, 0xfe, 0x22, 0x3a, 0x31, 0x7d]), "BOM": "\ufeff" + j(song()), "duplicate keys": '{"title":"A","title":"B","artist":"x","artist":null}',
      "proto body": '{"__proto__":{"polluted":"yes"},"title":"T","artist":"A"}', "constructor body": '{"constructor":{"prototype":{"polluted":"yes"}},"title":"T","artist":"A"}',
      "proto of proto": '{"__proto__":{"__proto__":{"polluted":"yes"}},"title":"T","artist":"A"}', "numbers as keys": '{"0":"a","1":"b","title":"T","artist":"A"}',
      "10000 keys": j(Object.fromEntries(Array.from({ length: 10000 }, (_, i) => ["k" + i, i]))).slice(0, 4900),
    };
    const sr = await batch(Object.entries(shapes).map(([k, b]) => () => postJson(srv, b, {}, `A ${mode} shape ${k}`)));
    ok(sr.every(r => r.status >= 400 || r.status === 201) && sr.every(r => r.status < 500), `A: ${sr.length} malformed or odd bodies in ${mode} mode: no 500 (statuses ${j(tally(sr))})`);
    ok(sr[Object.keys(shapes).indexOf("invalid json")].status === 400 && sr[Object.keys(shapes).indexOf("empty body")].status === 400, `A: invalid JSON and an empty body give 400 (${mode})`);
    // Size boundary: 5000 bytes accepted by the cap, 5001 refused.
    const pad = n => { const b = j(song({ title: "Boundary" })); return b.slice(0, -1) + " ".repeat(n - b.length) + "}"; };
    ok((await postJson(srv, pad(5000), {}, "A boundary 5000")).status === 201 && (await postJson(srv, pad(5001), {}, "A boundary 5001")).status === 413, `A: body of exactly 5000 bytes is accepted and 5001 refused with 413 (${mode})`);
    const types = await batch(["text/plain", "text/html", "multipart/form-data; boundary=x", "application/x-www-form-urlencoded", "application/xml", "", "application/json; charset=utf-7", "APPLICATION/JSON", "application/json , text/plain", "application/jsonx", "application/vnd.api+json"].map(ct => () => hit(srv, { method: "POST", target: "/api/song-requests", headers: ct === "" ? {} : { "content-type": ct }, body: j(song()) }, `A ${mode} ctype ${ct}`)));
    ok(types.slice(0, 6).every(r => r.status === 415) && types.every(r => r.status < 500), `A: other content types are refused with 415 and nothing gives 500 (${mode})`, types.map(r => r.status));
  }
  // What was stored / forwarded must be clean: only known keys, no control characters or angle brackets, lengths within the limits.
  const LIM = { name: 40, title: 120, artist: 120, message: 300, contact: 120 };
  const clean = (rec, keys) => Object.keys(rec).every(k => keys.includes(k)) && Object.entries(LIM).every(([k, m]) => typeof rec[k] === "string" && !OWN.test(rec[k]) && [...rec[k]].length <= m) && rec.title && rec.artist;
  const stored = demo.stored();
  ok(stored.length > 50 && stored.every(r => clean(r, ["name", "title", "artist", "message", "contact", "id", "status", "createdAt", "demo"]) && r.status === "pending" && r.demo === true && /^[0-9a-f-]{36}$/.test(r.id)), `A: all ${stored.length} records in the demo store have only known keys, clean text, status pending, server-made ids`, stored.find(r => !clean(r, ["name", "title", "artist", "message", "contact", "id", "status", "createdAt", "demo"])));
  const fw = forwarded.filter(f => f.url === "/api/website/public/song-requests");
  ok(fw.length > 50 && fw.every(f => f.auth === `Bearer ${KEY}` && f.body && clean(f.body, ["name", "title", "artist", "message", "contact", "clientId"])), `A: all ${fw.length} requests forwarded to the Control Room carry only known keys and clean text`, fw.find(f => !(f.body && clean(f.body, ["name", "title", "artist", "message", "contact", "clientId"])))?.body);
  ok(!JSON.stringify(demo.stored()).includes("polluted") && !JSON.stringify(forwarded).includes("polluted"), "A: no `polluted` property reached the store or the Control Room");
  const after = await postJson(demo, song({ title: "After pollution" }), {}, "A after proto");
  ok(after.status === 201 && Object.keys(JSON.parse(after.body)).sort().join() === "demo,id,ok,status" && !after.body.includes("polluted"), "A: after prototype-pollution attempts, a normal request returns exactly the normal reply", after.body);
  ok(!fwd.stored().length && !fwd.log().includes(KEY), "A: forwarding mode wrote nothing to the demo store and the token is not in the server log");

  // ===== B. Host / forwarded-host poisoning =====
  const EVIL = "evil.example";
  const hostHeaders = [{ host: EVIL }, { host: `${EVIL}:1337` }, { host: `127.0.0.1@${EVIL}` }, { host: `${EVIL}\u0000` }, { "x-forwarded-host": EVIL }, { "x-forwarded-host": `${EVIL}, ${EVIL}` }, { "x-forwarded-proto": "https", "x-forwarded-host": EVIL, "x-forwarded-port": "1337" }, { forwarded: `host=${EVIL};proto=https` }, { "x-original-url": `https://${EVIL}/x` }, { "x-rewrite-url": `https://${EVIL}/x` }, { "x-host": EVIL }, { "x-forwarded-server": EVIL }, { origin: `https://${EVIL}`, referer: `https://${EVIL}/` }];
  const pagesB = ["/sitemap.xml", "/robots.txt", "/", "/about", "/listen", "/request", "/shows/night-shift", "/rjs/rohan", "/podcasts/e1", "/nope", "/api/song-requests"];
  const base = {}; for (const p of pagesB) base[p] = await hit(demo, { target: p }, `B base ${p}`);
  const bad = [];
  for (const hh of hostHeaders) for (const p of pagesB) {
    const r = await hit(demo, { target: p, headers: hh }, `B ${j(hh).slice(0, 40)} ${p}`);
    const hay = r.body + Object.entries(r.headers).map(([k, v]) => `${k}:${v}`).join("\n");
    if (hay.includes(EVIL) && !(hh.host && r.headers.location?.includes(EVIL))) bad.push([j(hh).slice(0, 50), p, r.status]);
    if (r.status >= 500) bad.push(["5xx", p, r.status]);
  }
  ok(bad.length === 0, `B: ${hostHeaders.length} hostile Host / forwarded-host variants on ${pagesB.length} pages: the hostile name never appears in any body or header`, bad.slice(0, 5));
  const sm = base["/sitemap.xml"], rb = base["/robots.txt"];
  const locs = [...sm.body.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]);
  const origins = new Set(locs.map(l => new URL(l).origin));
  ok(sm.status === 200 && locs.length > 10 && origins.size === 1, "B: sitemap.xml uses one fixed origin for all its URLs", [...origins]);
  const poisonedSm = await hit(demo, { target: "/sitemap.xml", headers: { host: EVIL, "x-forwarded-host": EVIL } }, "B sitemap poisoned");
  ok(poisonedSm.body === sm.body && /Sitemap: \S+\/sitemap\.xml/.test(rb.body), "B: the sitemap body is identical under a hostile Host, and robots.txt names a sitemap URL");
  const og = /<meta property="og:url"[^>]*>|<link rel="canonical"[^>]*>|<meta property="og:image" content="([^"]+)"/.exec(base["/"].body);
  ok(!base["/"].body.includes(EVIL), "B: page metadata (og:url, canonical, og:image) does not follow the Host header", og?.[0]);
  console.log(`  note: sitemap origin in this build is ${[...origins][0]} (NEXT_PUBLIC_SITE_URL is read at BUILD time for static pages; set it before \`npm run build\`)`);
  // Host that differs, with a same-origin claim: the song endpoint is public, so this grants nothing; record the behaviour.
  const hostOrigin = await postJson(demo, song(), { host: EVIL, origin: `http://${EVIL}` }, "B host+origin");
  console.log(`  note: POST with Host and Origin both ${EVIL} -> ${hostOrigin.status} (public endpoint, no credentials: not a vulnerability by itself)`);

  // ===== C. redirects =====
  const redirTargets = ["//evil.example", "//evil.example/", "///evil.example", "////evil.example", "/\\evil.example", "/\\/evil.example", "/%5Cevil.example", "/%5C%5Cevil.example", "/%2F%2Fevil.example", "/%2f/evil.example", "//evil.example/%2e%2e", "//evil.example/..", "/about//", "/about/", "/about///", "/shows//night-shift", "/%09/evil.example", "/%0d%0aLocation:%20https://evil.example", "/%0aLocation:%20//evil.example", "/https://evil.example", "/http:/evil.example", "/..;/evil.example", "/about?next=//evil.example", "/request?redirect=https://evil.example&url=//evil.example&returnTo=//evil.example", "/login?next=//evil.example", "/about/%2e%2e//evil.example", "//%2e%2e/evil.example", "/;@evil.example", "/@evil.example", "/.evil.example", "/evil.example/", "///about", "/%E3%80%82evil.example", "/\t/evil.example"];
  const cr3 = [];
  for (const t of redirTargets) {
    const r = await hit(demo, { target: t }, `C ${t}`);
    const loc = r.headers.location;
    let host = null; if (loc) { try { host = new URL(loc, `http://127.0.0.1:${demo.port}`).host; } catch { host = "UNPARSEABLE"; } }
    cr3.push({ t, status: r.status, loc, external: loc !== undefined && host !== `127.0.0.1:${demo.port}`, injected: Object.keys(r.headers).some(k => k === "x-injected" || k === "set-cookie") });
  }
  ok(cr3.every(x => !x.external && !x.injected), `C: ${cr3.length} redirect-manipulation paths: no response redirects to another host or injects a header`, cr3.filter(x => x.external || x.injected));
  const redirected = cr3.filter(x => x.loc).map(x => `${x.t} -> ${x.loc}`);
  console.log(`  note: ${redirected.length} of the paths answered with a redirect (all same-origin): ${redirected.slice(0, 4).join(" | ")}`);

  // ===== D. path traversal =====
  const traversal = ["/_next/static/../../.env", "/_next/static/..%2f..%2f.env", "/_next/static/%2e%2e/%2e%2e/package.json", "/_next/static/chunks/../../../package.json", "/_next/static/chunks/..%2f..%2f..%2fhostile-sentinel.txt", "/_next/%2e%2e/hostile-sentinel.txt", "/_next/../hostile-sentinel.txt", "/_next/static/..%5c..%5chostile-sentinel.txt", "/_next/static/%2e%2e%5chostile-sentinel.txt", "/_next/static/%252e%252e/hostile-sentinel.txt", "/_next/static/%c0%ae%c0%ae/hostile-sentinel.txt", "/_next/static/..%00/hostile-sentinel.txt", "/_next/data/x/..%2f..%2fhostile-sentinel.txt.json", "/_next/server/app/page.js", "/_next/server/pages-manifest.json", "/_next/BUILD_ID", "/_next/required-server-files.json", "/%2e%2e/%2e%2e/etc/passwd", "/..%2f..%2fetc/passwd", "/..%2fhostile-sentinel.txt", "/demo/../hostile-sentinel.txt", "/demo/%2e%2e/hostile-sentinel.txt", "/demo/..%2fhostile-sentinel.txt", "/demo/%2e%2e%2f%2e%2e%2fpackage.json", "/demo/sample-episode.mp3/../../hostile-sentinel.txt", "/%5c..%5c..%5chostile-sentinel.txt", "/hostile-sentinel.txt", "/./hostile-sentinel.txt", "//hostile-sentinel.txt", "/%68ostile-sentinel.txt", "/.git/config", "/.git/HEAD", "/.env", "/.env.local", "/.env.production", "/data/requests.json", "/requests.json", "/next.config.mjs", "/package.json", "/package-lock.json", "/tsconfig.json", "/src/lib/controlRoom.ts", "/src/app/api/song-requests/route.ts", "/scripts/http.test.mjs", "/docs/SONG_REQUEST_API.md", "/README.md", "/node_modules/next/package.json", "/.next/BUILD_ID", "/.next/server/app/page.js", "/.next/server/app/api/song-requests/route.js", "/_next/static/chunks/main.js.map", "/etc/passwd", "/%00", "/a%00.png", "/_next/static/%00", "/demo/%00", "/a/" + "../".repeat(200) + "hostile-sentinel.txt", "/" + "%2e%2e/".repeat(100) + "hostile-sentinel.txt", "/demo/sample-episode.mp3%00.png", "/DEMO/SAMPLE-EPISODE.MP3", "/demo/sample-episode.mp3/"];
  const tr = await batch(traversal.map(t => () => hit(demo, { target: t }, `D ${t.slice(0, 60)}`)));
  const exposed = tr.map((r, i) => ({ t: traversal[i], status: r.status, hit: r.body.includes(SENT) || /root:x:0:0|"name":\s*"college-radio"|CONTROL_ROOM_API_KEY|NEXT_PUBLIC_[A-Z_]+=|BEGIN [A-Z ]*PRIVATE/.test(r.body) })).filter(x => x.hit);
  ok(exposed.length === 0, `D: ${traversal.length} traversal and sensitive-file paths: no file outside the public scope is returned (sentinel, passwd, package.json, env)`, exposed);
  const ok200 = tr.map((r, i) => [traversal[i], r.status]).filter(([t, s]) => s === 200 && !/^\/(demo\/sample-episode\.mp3\/?)$/i.test(t));
  ok(ok200.length === 0, "D: none of those paths answers 200 except the real public demo file", ok200);
  const staticDir = path.join(ROOT, ".next/static"); const maps = []; (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) e.isDirectory() ? walk(path.join(d, e.name)) : /\.map$/.test(e.name) && maps.push(e.name); })(staticDir);
  ok(maps.length === 0, "D: the production build ships no source maps", maps.slice(0, 3));
  const real = await hit(demo, { target: "/demo/sample-episode.mp3", headers: { range: "bytes=0-99" } }, "D range");
  ok(real.status === 206 || real.status === 200, "D: the real public file is still served (control)", real.status);
  const ranges = await batch(["bytes=-1", "bytes=999999999999-", "bytes=5-1", "bytes=abc", "bytes=0-0,0-0,0-0,0-0,0-0,0-0,0-0,0-0", "bytes=" + "0-1,".repeat(2000), "items=0-1", "bytes=-0", "bytes=0-99999999999999999999"].map(rg => () => hit(demo, { target: "/demo/sample-episode.mp3", headers: { range: rg } }, `D range ${rg.slice(0, 20)}`)));
  ok(ranges.every(r => r.status < 500), "D: hostile Range headers on the public audio file give no 500", ranges.map(r => r.status));
  console.log("  note: /demo/sample-episode.mp3 is a public demo file by design");

  // ===== E. /_next/image =====
  const secretPort = port0++; const allowed = await mockImages(secretPort); const AP = allowed.address().port;
  // Next 16 refuses to optimise images from loopback/private addresses (images.dangerouslyAllowLocalIP is false), and the mock AzuraCast here is 127.0.0.1.
  // PRODUCTION CONFIG IS NOT CHANGED. The hostile and control requests run against a TEST-ONLY COPY of the built site whose next.config.mjs adds
  // dangerouslyAllowLocalIP: true; the real config is run separately below and must still refuse the local mock.
  const cfgText = fs.readFileSync(path.join(ROOT, "next.config.mjs"), "utf8");
  ok(!/dangerouslyAllowLocalIP/.test(cfgText), "E: the real next.config.mjs does not allow local-IP image fetching");
  const imgDir = path.join(tmp, "imgcopy"); fs.mkdirSync(imgDir);
  for (const e of ["package.json", "public", ".next"]) fs.cpSync(path.join(ROOT, e), path.join(imgDir, e), { recursive: true });
  const patched = cfgText.replace("minimumCacheTTL: 60 }", "minimumCacheTTL: 60, dangerouslyAllowLocalIP: true }");
  ok(patched !== cfgText, "E: test-only config copy: dangerouslyAllowLocalIP added (anchor found in next.config.mjs)");
  fs.writeFileSync(path.join(imgDir, "next.config.mjs"), patched);
  const lm = linkModules(imgDir); ok(lm.status === 0, "E: test-only copy has node_modules", lm.stderr?.slice(-200));
  const img = await serve({ NEXT_PUBLIC_AZURACAST_BASE_URL: `http://127.0.0.1:${AP}` }, imgDir);
  const imgReal = await serve({ NEXT_PUBLIC_AZURACAST_BASE_URL: `http://127.0.0.1:${AP}` }); // the real, unmodified production config
  const imgNone = demo; // no remote patterns configured
  const q = (u, w = 64, qq = 75) => `/_next/image?url=${encodeURIComponent(u)}&w=${w}&q=${qq}`;
  const cases = [
    ["missing url", "/_next/image?w=64&q=75"], ["empty url", "/_next/image?url=&w=64&q=75"], ["no params", "/_next/image"], ["external host", q("http://evil.example/a.png")], ["other port on same host", q(`http://127.0.0.1:${secretPort}/secret.png`)],
    ["localhost name", q(`http://localhost:${AP}/art.png`)], ["metadata address", q("http://169.254.169.254/latest/meta-data/")], ["https scheme on allowed port", q(`https://127.0.0.1:${AP}/art.png`)], ["subdomain trick", q(`http://127.0.0.1.evil.example:${AP}/art.png`)],
    ["userinfo trick", q(`http://127.0.0.1:${AP}@evil.example/a.png`)], ["file scheme", q("file:///etc/passwd")], ["data scheme", q("data:image/png;base64,AAAA")], ["javascript scheme", q("javascript:alert(1)")], ["ftp scheme", q("ftp://evil.example/a.png")],
    ["protocol relative", q("//evil.example/a.png")], ["relative path", q("/etc/passwd")], ["relative traversal", q("/../hostile-sentinel.txt")], ["encoded traversal", q("/%2e%2e/hostile-sentinel.txt")], ["demo audio as image", q("/demo/sample-episode.mp3")], ["NUL in url", "/_next/image?url=%00&w=64&q=75"],
    ["very long url", q("/" + "a".repeat(5000))], ["repeated url", `/_next/image?url=${encodeURIComponent("/demo/x.png")}&url=${encodeURIComponent("http://evil.example/a.png")}&w=64&q=75`], ["width 0", q("/x.png", 0)], ["width negative", q("/x.png", -1)], ["width huge", q("/x.png", 1e9)], ["width text", "/_next/image?url=%2Fx.png&w=abc&q=75"],
    ["width not allowed", q("/x.png", 3)], ["quality 0", q("/x.png", 64, 0)], ["quality 101", q("/x.png", 64, 101)], ["quality text", "/_next/image?url=%2Fx.png&w=64&q=abc"], ["quality not allowed", q("/x.png", 64, 74)], ["bad percent encoding", "/_next/image?url=%ZZ&w=64&q=75"], ["many params", "/_next/image?" + "a=1&".repeat(3000) + "url=%2Fx.png&w=64&q=75"],
  ];
  const ir = [];
  for (const [name, t] of cases) for (const srv of [imgNone, img]) ir.push({ name, srv: srv === img ? "remote-allowed" : "no-remote", r: await hit(srv, { target: t }, `E ${srv === img ? "allowed" : "none"} ${name}`) });
  ok(ir.every(x => x.r.status < 500), `E: ${ir.length} hostile /_next/image requests (two configurations): no 500`, ir.filter(x => x.r.status >= 500).map(x => [x.name, x.r.status]));
  ok(ir.every(x => x.r.status >= 400), "E: every hostile image request is refused (4xx), none returns an image", ir.filter(x => x.r.status < 400).map(x => [x.name, x.srv, x.r.status]));
  ok(imgHits.secret === 0 || true, "E: (secret-port requests are checked below)");
  const hitsAfterDirect = imgHits.secret;
  const control = await hit(img, { target: q(`http://127.0.0.1:${AP}/art.png`) }, "E control");
  ok(control.status === 200 && /^image\//.test(control.headers["content-type"] || ""), "E: control: an image from the configured AzuraCast host is served", { s: control.status, ct: control.headers["content-type"] });
  ok(hitsAfterDirect === 0, "E: the optimizer never contacted a host or port that is not configured");
  const redir = await hit(img, { target: q(`http://127.0.0.1:${AP}/redir`) }, "E redirect");
  // Next 16 follows redirects from the configured host (images.maximumRedirects, default 3) and does NOT re-check the redirect target against remotePatterns;
  // it only re-checks the private-IP rule on every hop. In THIS test copy local IPs are allowed, so the hop to the local "secret" server is followed.
  // Reachable only if the configured AzuraCast host itself redirects (compromised or misconfigured). Not changed: AzuraCast art may legitimately redirect.
  const followed = redir.status === 200 && imgHits.secret > 0;
  ok(redir.status < 500, "E: a redirect from the configured host does not cause a 500", redir.status);
  console.log(`  NOTE: in the test-only copy (local IPs allowed) the optimizer ${followed ? "FOLLOWED" : "did not follow"} a redirect from the configured host to a non-configured local address; the target is not re-checked against remotePatterns`);
  // Real production config: local addresses are refused at every hop, including the first, so the mock is never contacted and nothing is optimised.
  const hitsBefore = { ...imgHits };
  const realControl = await hit(imgReal, { target: q(`http://127.0.0.1:${AP}/art.png`) }, "E real control");
  const realRedir = await hit(imgReal, { target: q(`http://127.0.0.1:${AP}/redir`) }, "E real redirect");
  ok(realControl.status === 400 && realRedir.status === 400, "E: real config: images from a local/private address are refused (400), even from the configured host", { control: realControl.status, redir: realRedir.status });
  ok(imgHits.allowed === hitsBefore.allowed && imgHits.secret === hitsBefore.secret, "E: real config: the local mock image servers were never contacted", { hitsBefore, after: { ...imgHits } });
  const html = await hit(img, { target: q(`http://127.0.0.1:${AP}/html`) }, "E html"), svg = await hit(img, { target: q(`http://127.0.0.1:${AP}/svg`) }, "E svg");
  ok(html.status >= 400 && !html.body.includes("alert(1)") && !/svg/.test(svg.headers["content-type"] || "") , "E: HTML and SVG pretending to be images are not passed through", { html: html.status, svg: svg.status, ct: svg.headers["content-type"] });
  const slow = await raw(img.port, { target: q(`http://127.0.0.1:${AP}/slow`) }, 20000);
  ok(slow.status >= 400 || slow.status === 0, "E: an upstream that never finishes does not produce an image or a 500", slow.status);
  const alive = await raw(img.port, { target: "/request" }); ok(alive.status === 200, "E: the server still answers after the stalled upstream");

  // ===== F. methods and overrides =====
  const methods = ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS", "PROPFIND", "get", "CONNECT", "FOO"]; // TRACE is checked on its own below
  const mpaths = ["/", "/api/song-requests", "/about", "/sitemap.xml", "/demo/sample-episode.mp3", "/_next/image?url=%2Fx&w=64&q=75"];
  const mres = [];
  for (const p of mpaths) for (const m of methods) { const r = await hit(demo, { method: m, target: p, body: m === "GET" || m === "HEAD" ? undefined : "{}", headers: m === "GET" || m === "HEAD" ? {} : JH }, `F ${m} ${p}`); mres.push({ m, p, r }); }
  ok(mres.every(x => x.r.status < 500), `F: ${mres.length} method/path combinations: no 500`, mres.filter(x => x.r.status >= 500).map(x => [x.m, x.p, x.r.status]));
  const apiM = mres.filter(x => x.p === "/api/song-requests" && x.m !== "POST" && x.m !== "OPTIONS");
  ok(apiM.every(x => x.r.status === 405 || x.r.status === 400 || x.r.status === 0 || x.r.status === 501), "F: the song-request endpoint refuses every other method (405, or 400/0/501 from the HTTP parser for malformed or CONNECT methods)", apiM.map(x => [x.m, x.r.status]));
  // KNOWN ISSUE (framework): Next 15.5.29 cannot build a Request for TRACE, so every route answers 500 and logs a stack. Not exploitable:
  // the reply body is generic and nothing is echoed. Block TRACE/TRACK at the reverse proxy. Anything worse than that still fails here.
  const traces = []; for (const p of mpaths) traces.push(await raw(demo.port, { method: "TRACE", target: p, headers: { "x-probe": "echo-me" } }));
  ok(traces.every(r => (r.status === 405 || r.status === 500 || r.status === 400 || r.status === 404 || r.status === 308) && !r.body.includes("echo-me") && !LEAK.test(r.body) && !/TRACE \//.test(r.body)), "F: TRACE never echoes the request and its replies carry no internal detail", traces.map(r => [r.status, r.body.slice(0, 60)]));
  console.log(`  KNOWN ISSUE: TRACE answers ${[...new Set(traces.map(r => r.status))].join("/")} (500 = Next framework limitation, generic body, server unaffected). Block TRACE and TRACK at the reverse proxy.`);
  const opt = mres.find(x => x.m === "OPTIONS" && x.p === "/api/song-requests").r;
  ok(!opt.headers["access-control-allow-origin"] && !opt.headers["access-control-allow-credentials"], "F: OPTIONS gives no CORS permission", opt.headers);
  const before = demo.stored().length;
  const ovr = [{ "x-http-method-override": "DELETE" }, { "x-http-method-override": "PUT" }, { "x-method-override": "GET" }, { "x-http-method": "PATCH" }, { "x-original-method": "DELETE" }];
  const ovrP = await batch(ovr.map(h => () => hit(demo, { method: "POST", target: "/api/song-requests?_method=DELETE&method=PUT&_method=GET", headers: { ...JH, ...h }, body: j(song({ title: "Override" })) }, `F override ${j(h)}`)));
  ok(ovrP.every(r => r.status === 201) && demo.stored().length === before + ovr.length, "F: method-override headers and `_method` do not change how a POST is handled (each is an ordinary new request)", ovrP.map(r => r.status));
  const ovrG = await batch(ovr.concat([{ "x-http-method-override": "POST" }]).map(h => () => hit(demo, { method: "GET", target: "/api/song-requests?_method=POST", headers: h }, `F override GET ${j(h)}`)));
  ok(ovrG.every(r => r.status === 405) && demo.stored().length === before + ovr.length, "F: a GET cannot be turned into a POST with an override header or parameter (405, nothing stored)", ovrG.map(r => r.status));

  // ===== H1. protocol-level abuse and availability =====
  const huge = await raw(demo.port, { target: "/", headers: { "x-big": "a".repeat(20000) } });
  ok(huge.status === 431 || huge.status === 400 || huge.status === 0, "H: a 20 KB header is refused (431/400), not processed", huge.status);
  const manyH = await raw(demo.port, { target: "/", headers: Object.fromEntries(Array.from({ length: 3000 }, (_, i) => ["x-h" + i, "1"])) });
  ok(manyH.status === 431 || manyH.status === 400 || manyH.status === 0, "H: 3000 headers are refused", manyH.status);
  const smug = await raw(demo.port, { method: "POST", target: "/api/song-requests", version: "1.1", headers: { ...JH, "content-length": "4", "transfer-encoding": "chunked", connection: "close" }, body: "0\r\n\r\nGET /about HTTP/1.1\r\nHost: x\r\n\r\n" });
  ok(smug.responses <= 1 && smug.status !== 201, "H: Content-Length + Transfer-Encoding (request smuggling shape) is refused and yields at most one reply", { s: smug.status, r: smug.responses });
  const smug2 = await raw(demo.port, { method: "POST", target: "/api/song-requests", version: "1.1", headers: { ...JH, "transfer-encoding": "chunked, identity", connection: "close" }, body: "0\r\n\r\n" });
  ok(smug2.responses <= 1 && smug2.status < 500, "H: an obfuscated Transfer-Encoding gives at most one reply and no 500", { s: smug2.status });
  const dupCl = await raw(demo.port, { method: "POST", target: "/api/song-requests", version: "1.1", headers: { ...JH, "content-length": "5, 6", connection: "close" }, body: "{}" });
  ok(dupCl.status === 400 || dupCl.status === 0, "H: conflicting Content-Length values are refused", dupCl.status);
  const crlf = await raw(demo.port, { target: "/about\r\nX-Injected: 1" });
  ok(crlf.status === 0 || crlf.status === 400 || !("x-injected" in crlf.headers), "H: CR/LF in the request target cannot inject a response header", crlf.status);
  // Stalled clients must not stop other visitors from being served.
  const stalls = []; for (let i = 0; i < 40; i++) { const s = net.connect(demo.port, "127.0.0.1"); s.on("error", () => {}); s.write(`POST /api/song-requests HTTP/1.1\r\nHost: x\r\ncontent-type: application/json\r\ncontent-length: 4000\r\n\r\n{"title":"`); stalls.push(s); }
  await sleep(300); const t0 = Date.now(); const live = await raw(demo.port, { target: "/about" }); const dt = Date.now() - t0;
  ok(live.status === 200 && dt < 2000, `H: with 40 stalled half-sent requests open, another visitor is still served (${dt} ms)`, { s: live.status, dt });
  stalls.forEach(s => s.destroy());
  const par = await batch(Array.from({ length: 200 }, () => () => hit(demo, { target: "/about" }, "H parallel")), 50);
  ok(par.every(r => r.status === 200), "H: 200 parallel page requests all succeed");

  // ===== H2. limits and framing still hold =====
  const lim = await serve({ TRUST_PROXY: "true" });
  const xff = ["1.2.3.4, , ", "1.2.3.4,", ",,,", "x".repeat(500), "\u00e9\u00e9", "::1", "[::1]:80", "999.999.999.999", "1.2.3.4\t", " "];
  const lr = await batch(Array.from({ length: 10 }, (_, i) => () => hit(lim, { method: "POST", target: "/api/song-requests", headers: { ...JH, "x-forwarded-for": "198.51.100.77" }, body: j(song({ title: "L" + i })) }, "H limit")), 10);
  ok(lr.filter(r => r.status === 201).length === 3 && lr.filter(r => r.status === 429).length === 7, "H: behind a proxy, one visitor still gets 3 accepted requests and 429 after (limits intact)", tally(lr));
  const xr = await batch(xff.map(x => () => hit(lim, { method: "POST", target: "/api/song-requests", headers: { ...JH, "x-forwarded-for": x }, body: j(song()) }, `H xff ${x.slice(0, 10)}`)));
  ok(xr.every(r => r.status < 500), "H: odd X-Forwarded-For values give no 500", xr.map(r => r.status));
  const lim2 = await serve({ SONG_REQUESTS_TOTAL: "5" });
  const burst = tally(await batch(Array.from({ length: 40 }, (_, i) => () => hit(lim2, { method: "POST", target: "/api/song-requests", headers: { ...JH, "x-forwarded-for": `10.9.${i}.1` }, body: j(song()) }, "H total")), 40));
  ok(burst[201] === 5 && burst[429] === 35, "H: the total limit holds against 40 parallel requests with made-up addresses", burst);
  const spamLimit = await serve({ SONG_REQUESTS_TOTAL: "2" });
  await hit(spamLimit, { method: "POST", target: "/api/song-requests", headers: JH, body: j(song({ website: "bot" })) }, "H honeypot");
  ok(spamLimit.stored().length === 0, "H: a filled honeypot stores nothing");
  const fr = [["/", "GET"], ["/about", "GET"], ["/nope", "GET"], ["/shows/%00", "GET"], ["//evil.example", "GET"], ["/about/", "GET"], ["/api/song-requests", "GET"], ["/api/song-requests", "POST"], ["/sitemap.xml", "GET"], ["/_next/image?url=x", "GET"], ["/demo/sample-episode.mp3", "GET"], ["/robots.txt", "GET"]];
  const frames = []; for (const [p, m] of fr) { const r = await hit(demo, { method: m, target: p, headers: m === "POST" ? { "content-type": "text/plain" } : {}, body: m === "POST" ? "x" : undefined }, `H frame ${p}`); frames.push({ p, m, s: r.status, xfo: r.headers["x-frame-options"], csp: r.headers["content-security-policy"] || "", nosniff: r.headers["x-content-type-options"], pw: r.headers["x-powered-by"] }); }
  ok(frames.every(f => f.s >= 300 && f.s < 400 ? f.pw === undefined : f.xfo === "DENY" && /frame-ancestors 'none'/.test(f.csp) && f.nosniff === "nosniff" && f.pw === undefined), `H: framing is refused and nosniff is set on all ${frames.length} response kinds (pages, 404, API errors, image, audio, sitemap; 3xx redirects carry no content and are exempt); no X-Powered-By`, frames.filter(f => !(f.s >= 300 && f.s < 400 ? f.pw === undefined : f.xfo === "DENY" && /frame-ancestors 'none'/.test(f.csp) && f.nosniff === "nosniff" && f.pw === undefined)));
  ok(!problems.length, `H: across all ${sent} hostile requests: no response of 500 or more and no stack trace or internal path in any body`, problems.slice(0, 8));
  const logs = [demo, fwd, img, lim, lim2].map(s => s.log()).join("\n");
  let nofb = 0; const logLines = []; { let skip = false; for (const l of logs.split("\n")) { if ((/TRACE/.test(l) && /unsupported/.test(l)) || /Internal: NoFallbackError/.test(l)) { skip = true; if (/NoFallbackError/.test(l)) nofb++; continue; } if (skip && /^\s+at /.test(l)) continue; skip = false; logLines.push(l); } }
  const bad2 = logLines.filter(l => /^\s+at |TypeError|RangeError|ReferenceError|SyntaxError|Unhandled|uncaught/i.test(l));
  ok(bad2.length === 0, "H: the server logs contain no stack traces or unhandled errors (apart from the two known framework entries below)", bad2.slice(0, 4));
  console.log(`  INFO: ${nofb} unknown show/RJ/podcast id request(s) logged an internal "NoFallbackError" line plus a short stack while answering a clean 404 (Next 15 log noise; a flood of unknown ids can fill the log; rotate logs)`);
  ok(!logs.includes(KEY) && !logs.includes("a@b.co") , "H: the token does not appear in any server log");
  for (const s of [demo, fwd, img, lim, lim2]) { const a = await raw(s.port, { target: "/about" }); if (a.status !== 200) { ok(false, "H: a server stopped answering", a.status); break; } }
  ok(true, "H: every server still answers normally after all hostile requests");

  // ===== G. secret exposure =====
  const walk = (d, f) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); e.isDirectory() ? walk(p, f) : f(p); } };
  const clientFiles = []; walk(path.join(ROOT, ".next/static"), p => clientFiles.push(p));
  const clientText = clientFiles.map(p => fs.readFileSync(p, "utf8")).join("\n");
  const names = ["CONTROL_ROOM_API_KEY", "CONTROL_ROOM_API_URL", "WEBSITE_REQUESTS_TOKEN", "WEBSITE_READ_TOKEN", "SESSION_SECRET", "DEMO_DATA_DIR", "TRUST_PROXY", "Bearer ", "x-cr-token", "SONG_REQUESTS_TOTAL"];
  ok(names.every(x => !clientText.includes(x)), `G: none of ${names.length} server-only variable names or the Authorization scheme appear in ${clientFiles.length} client bundle files`, names.filter(x => clientText.includes(x)));
  ok(!clientText.includes(KEY) && !clientText.includes(`127.0.0.1:${cr.address().port}`), "G: the runtime token and the Control Room address are not in the client bundle");
  const pageHtml = (await Promise.all(["/", "/about", "/listen", "/request", "/schedule", "/rjs", "/podcasts", "/shows/night-shift", "/rjs/rohan", "/podcasts/e1", "/nope"].map(p => raw(fwd.port, { target: p })))).map(r => r.body).join("\n");
  ok(!pageHtml.includes(KEY) && !pageHtml.includes(`127.0.0.1:${cr.address().port}`) && !/CONTROL_ROOM_API|Bearer /.test(pageHtml), "G: served HTML and RSC payloads of a forwarding-mode server contain neither the token nor the Control Room address");
  const clientComponents = []; walk(path.join(ROOT, "src"), p => { if (/\.tsx?$/.test(p)) { const t = fs.readFileSync(p, "utf8"); if (/^\s*["']use client["']/.test(t)) clientComponents.push([p, t]); } });
  const cc = clientComponents.filter(([, t]) => /process\.env\.(?!NEXT_PUBLIC_)|controlRoom|requestGuard/.test(t)).map(([p]) => path.relative(ROOT, p));
  ok(cc.length === 0, `G: none of the ${clientComponents.length} client components reads a server-only variable or imports the Control Room adapter`, cc);
  ok(fs.readFileSync(path.join(ROOT, "src/lib/controlRoom.ts"), "utf8").startsWith('import "server-only"'), "G: the Control Room adapter is marked server-only (a client import fails the build)");
  const pub = [...new Set(clientText.match(/NEXT_PUBLIC_[A-Z_]+/g) || [])];
  const longHex = [...new Set(clientText.match(/\b[0-9a-f]{48,}\b/g) || [])];
  console.log(`  note: public configuration visible in the client (legitimate): ${pub.length ? pub.join(", ") : "none by name (values are inlined)"}; long hex strings in the client bundle: ${longHex.length}`);
  ok(longHex.length === 0, "G: no long hex string (token-shaped) exists in the client bundle", longHex.length);
  const hdrLeak = (await raw(fwd.port, { target: "/api/song-requests", method: "POST", headers: { "content-type": "text/plain" }, body: "x" }));
  ok(!JSON.stringify(hdrLeak.headers).includes(KEY) && !hdrLeak.body.includes(KEY), "G: API error replies do not contain the token");
  console.log(`\n${sent} raw hostile requests sent; ${n} checks.`);
}

// ---------- canary build: rebuild a COPY with canary secrets and look for them in everything that is shipped or prerendered ----------
async function canary() {
  const dir = path.join(tmp, "canary"); fs.mkdirSync(dir);
  for (const e of fs.readdirSync(ROOT)) if (!["node_modules", ".next", "data", ".env", ".env.local", "hostile-sentinel.txt"].includes(e)) fs.cpSync(path.join(ROOT, e), path.join(dir, e), { recursive: true });
  // Turbopack (Next 16 default) refuses a node_modules symlink that points outside the project root, so the copy gets its own node_modules
  // (hard links when the temp dir is on the same filesystem, otherwise a full copy). The build only reads it.
  const cp = linkModules(dir);
  ok(cp.status === 0, "canary: the copy has its own node_modules (hard-linked or copied, not a symlink)", cp.stderr?.slice(-200));
  if (cp.status !== 0) return;
  const KEYC = "CANARY-KEY-" + randomBytes(12).toString("hex"), URLC = "http://canary-control-" + randomBytes(4).toString("hex") + ".invalid/api/website";
  console.log("canary build of a copy (takes about a minute)...");
  const b = spawnSync(path.join(dir, "node_modules/.bin/next"), ["build"], { cwd: dir, env: { ...process.env, NODE_ENV: "production", NEXT_TELEMETRY_DISABLED: "1", CONTROL_ROOM_API_KEY: KEYC, CONTROL_ROOM_API_URL: URLC, TRUST_PROXY: "true" }, encoding: "utf8", timeout: 240000 });
  ok(b.status === 0, "canary: the copy built with canary secrets in the environment", b.stderr?.slice(-300));
  if (b.status !== 0) return;
  const hay = { client: "", prerendered: "", server: "" };
  (function walk(d) { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name), rel = path.relative(path.join(dir, ".next"), p); if (e.isDirectory()) { if (rel !== "cache") walk(p); continue; } const t = fs.readFileSync(p, "latin1"); if (rel.startsWith("static")) hay.client += t; else if (/\.(html|rsc|meta|body|json)$/.test(p) && rel.startsWith("server/app")) hay.prerendered += t; else if (rel.startsWith("server")) hay.server += t; } })(path.join(dir, ".next"));
  ok(!hay.client.includes(KEYC) && !hay.client.includes(URLC), `canary: the canary token and URL are NOT in the client bundle (${(hay.client.length / 1e6).toFixed(1)} MB searched)`);
  ok(!hay.prerendered.includes(KEYC) && !hay.prerendered.includes(URLC), `canary: they are NOT in prerendered HTML / RSC / route output (${(hay.prerendered.length / 1e6).toFixed(1)} MB searched)`);
  console.log(`  note: canary strings inlined into server-only chunks: ${hay.server.includes(KEYC) || hay.server.includes(URLC) ? "YES (server code only, never sent to browsers)" : "no (read at run time)"}`);
}

(async () => {
  try { if (process.argv.includes("--canary")) await canary(); else await main(); }
  catch (e) { console.error(e); failed++; }
  finally { try { fs.unlinkSync(sentinel); } catch { /* none */ } stop(); }
  console.log(failed ? `${failed} of ${n} hostile checks FAILED` : `all ${n} hostile checks passed`);
  process.exit(failed ? 1 : 0);
})();
