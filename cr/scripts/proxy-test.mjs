// Reverse proxy test: nginx in front of the REAL built control room, the REAL built website and a recording stand-in upstream.
// Tests the files in deploy/nginx (control-room.conf + block-methods.conf): they are copied into a temp directory with only the upstream address,
// the listen port and the include path replaced. Run with the nginx from apt (Ubuntu 24.04: 1.24.0), NOT with Docker.
//   npm run build            (here and in ../college-radio, or WEBSITE_DIR=<path>)
//   npm run test:proxy       (needs `nginx` on the PATH; runs as root or as a user that may bind 127.0.0.1 ports)
// Checks: direct TRACE = 500 on both apps (documented Next 15.5 limit); via nginx TRACE/TRACK in any case and unusual methods = 405 with an Allow header
// and the app never sees them (spy upstream records nothing, real app logs do not grow); GET/HEAD/POST/PUT/PATCH/DELETE/OPTIONS pass; Host is preserved
// (login and a POST with Origin work through the proxy, a wrong Origin is still refused); X-Forwarded-For is overwritten, never appended.
import { spawn, spawnSync } from "node:child_process";
import http from "node:http";
import { randomBytes } from "node:crypto";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const CR = process.cwd();
const SITE = path.resolve(process.env.WEBSITE_DIR || path.join(CR, "..", "college-radio"));
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "proxy-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [];
const stop = () => kids.forEach(k => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const base = 6100 + Math.floor(Math.random() * 300);
const P = { cr: base, site: base + 1, spy: base + 2, pxCr: base + 3, pxSite: base + 4, pxSpy: base + 5 };
const PASSWORD = "Correct-horse-battery-1";
const ALLOW = "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS";

// ---- a raw HTTP client that can send any method (fetch refuses TRACE/TRACK) ----
const raw = (port, method, p = "/", { headers = {}, body } = {}) => new Promise(resolve => {
  const r = http.request({ host: "127.0.0.1", port, method, path: p, headers, agent: false }, resp => {
    let b = ""; resp.setEncoding("utf8"); resp.on("data", d => { b += d; }); resp.on("end", () => resolve({ status: resp.statusCode, headers: resp.headers, body: b }));
  });
  r.on("error", e => resolve({ status: 0, body: "", headers: {}, error: String(e) }));
  r.setTimeout(15_000, () => r.destroy(new Error("timeout")));
  if (body !== undefined) r.write(body);
  r.end();
});

// ---- spy upstream: records everything it receives ----
const hits = [];
const spy = http.createServer((req, res) => {
  let b = ""; req.setEncoding("utf8"); req.on("data", d => { b += d; });
  req.on("end", () => {
    hits.push({ method: req.method, url: req.url, host: req.headers.host, xff: req.headers["x-forwarded-for"], xfp: req.headers["x-forwarded-proto"], connection: req.headers.connection, body: b });
    res.writeHead(200, { "content-type": "application/json" });
    res.end(req.method === "HEAD" ? undefined : JSON.stringify({ method: req.method }));
  });
});

// ---- nginx config generated from the shipped files ----
function server(template, upstreamPort, listenPort, name) {
  let t = fs.readFileSync(template, "utf8").split("# TLS variant")[0];
  t = t.replace(/cr_app/g, name).replace("app:3000", `127.0.0.1:${upstreamPort}`).replace("listen 8080;", `listen 127.0.0.1:${listenPort};`)
    .replace("/etc/nginx/block-methods.conf", path.join(CR, "deploy/nginx/block-methods.conf"));
  return t;
}
const tpl = path.join(CR, "deploy/nginx/control-room.conf");
const conf = path.join(tmp, "nginx.conf");
fs.writeFileSync(conf, `user root;
worker_processes 1; daemon off; pid ${tmp}/nginx.pid; error_log ${tmp}/nginx-error.log notice;
events { worker_connections 256; }
http {
  access_log ${tmp}/nginx-access.log;
  client_body_temp_path ${tmp}/body; proxy_temp_path ${tmp}/proxy; fastcgi_temp_path ${tmp}/fcgi; uwsgi_temp_path ${tmp}/uwsgi; scgi_temp_path ${tmp}/scgi;
${server(tpl, P.cr, P.pxCr, "up_cr")}
${server(tpl, P.site, P.pxSite, "up_site")}
${server(tpl, P.spy, P.pxSpy, "up_spy")}
}
`);

async function serve(dir, port, env, probe, label) {
  const log = path.join(tmp, `${label}.log`), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(dir, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: dir, env, detached: true, stdio: ["ignore", out, out] }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`http://127.0.0.1:${port}${probe}`)).status === 200) return log; } catch { /* not up */ } await sleep(300); }
  throw new Error(`${dir} did not start: ${fs.readFileSync(log, "utf8")}`);
}
const size = f => fs.statSync(f).size;

try {
  const ver = spawnSync("nginx", ["-v"], { encoding: "utf8" });
  console.log("nginx:", (ver.stderr || ver.stdout || "not found").trim(), "(from the system package manager, not Docker)");
  const t = spawnSync("nginx", ["-t", "-c", conf], { encoding: "utf8" });
  ok(t.status === 0, "nginx -t accepts the config generated from deploy/nginx/*.conf", t.stderr);

  await new Promise(r => spy.listen(P.spy, "127.0.0.1", r));
  const crEnv = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: process.env.CR_DATABASE_URL || `file:${path.join(tmp, "cr.db")}`,
    SESSION_SECRET: randomBytes(32).toString("hex"), WEBSITE_REQUESTS_TOKEN: "", WEBSITE_READ_TOKEN: "", SEED_DEMO_DATA: "false", ANNOUNCEMENT_BACKEND: "simulated", TRUST_PROXY: "true" };
  const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "proxyboss", "--role", "admin"], { cwd: CR, env: crEnv, input: PASSWORD + "\n", encoding: "utf8" });
  ok(made.status === 0, "control room administrator created", made.stderr);
  const crLog = await serve(CR, P.cr, crEnv, "/login", "cr");
  const siteLog = await serve(SITE, P.site, { ...process.env, NODE_ENV: "production", TRUST_PROXY: "true", DEMO_DATA_DIR: path.join(tmp, "site"), NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${P.pxSite}` }, "/request", "site");
  kids.push(spawn("nginx", ["-c", conf], { detached: true, stdio: "ignore" }));
  for (let i = 0; i < 50; i++) { const r = await raw(P.pxSpy, "GET", "/up"); if (r.status === 200) break; await sleep(200); }
  hits.length = 0;

  // ---- 1. direct TRACE: the documented framework limit (finding 3) ----
  const logBefore = { cr: size(crLog), site: size(siteLog) };
  const dCr = await raw(P.cr, "TRACE", "/"), dSite = await raw(P.site, "TRACE", "/");
  await sleep(600);
  ok(dCr.status === 500 && dSite.status === 500, "direct TRACE to the control room and to the website answers 500 (Next 15.5 limit, documented)", { cr: dCr.status, site: dSite.status });
  ok(size(crLog) > logBefore.cr && size(siteLog) > logBefore.site, "that direct TRACE is visible in both app logs (so 'log did not grow' below is a real signal)");
  const afterDirect = { cr: size(crLog), site: size(siteLog) };

  // ---- 2. via nginx: TRACE / TRACK / unusual methods = 405 + Allow, the app never sees them ----
  const blocked = ["TRACE", "TRACK", "trace", "track", "TrAcE", "tRaCk", "PROPFIND", "MKCOL", "FOO", "LOCK"];
  for (const [label, port] of [["control room", P.pxCr], ["website", P.pxSite]]) {
    const bad = [];
    for (const m of blocked) {
      const r = await raw(port, m, "/", { headers: { "max-forwards": "0" } });
      if (r.status !== 405 || r.headers.allow !== ALLOW || /stack|at \w+ \(|next|node_modules/i.test(r.body.replace(/<center>nginx<\/center>/, ""))) bad.push({ m, status: r.status, allow: r.headers.allow });
    }
    ok(bad.length === 0, `via nginx (${label}): ${blocked.length} blocked methods (TRACE/TRACK in any case, PROPFIND, MKCOL, LOCK, FOO) all answer 405 with Allow "${ALLOW}"`, bad);
  }
  const spyBlocked = [];
  for (const m of blocked) { const r = await raw(P.pxSpy, m, "/blocked"); if (r.status !== 405) spyBlocked.push([m, r.status]); }
  ok(spyBlocked.length === 0 && hits.length === 0, "via nginx (spy upstream): the same methods give 405 and the upstream received 0 requests", { spyBlocked, received: hits.length });
  const withBody = await raw(P.pxSpy, "TRACE", "/blocked", { headers: { "content-length": "5" }, body: "hello" });
  ok(withBody.status === 405 && hits.length === 0, "TRACE with a body is refused too, upstream still saw nothing");
  await sleep(600);
  ok(size(crLog) === afterDirect.cr && size(siteLog) === afterDirect.site, "the real apps' logs did not grow after all blocked methods through nginx (no 500, no stack trace)", { cr: size(crLog) - afterDirect.cr, site: size(siteLog) - afterDirect.site });
  const acc = fs.readFileSync(path.join(tmp, "nginx-access.log"), "utf8");
  ok(/"TRACE \/ HTTP\/1\.1" 405/.test(acc) && /"TRACK \/ HTTP\/1\.1" 405/.test(acc), "nginx access log records the refusals as 405");

  // ---- 3. normal methods pass ----
  const bad = [];
  for (const m of ["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    hits.length = 0;
    const r = await raw(P.pxSpy, m, "/ok?x=1", { headers: m === "POST" || m === "PUT" || m === "PATCH" ? { "content-type": "text/plain", "content-length": "7" } : {}, body: m === "POST" || m === "PUT" || m === "PATCH" ? "payload" : undefined });
    const h = hits[0];
    if (r.status !== 200 || !h || h.method !== m || h.url !== "/ok?x=1" || (["POST", "PUT", "PATCH"].includes(m) && h.body !== "payload")) bad.push({ m, status: r.status, h });
  }
  ok(bad.length === 0, "GET, HEAD, POST, PUT, PATCH, DELETE, OPTIONS all reach the upstream with method, path, query and body intact", bad);
  const big = await raw(P.pxSpy, "POST", "/big", { headers: { "content-type": "application/octet-stream" }, body: Buffer.alloc(13 * 1024 * 1024).toString("latin1") });
  ok(big.status === 413, "a 13 MB body is refused by nginx with 413 (client_max_body_size 12m)", big.status);
  const g1 = await raw(P.pxCr, "GET", "/login"), g2 = await raw(P.pxSite, "GET", "/request"), g3 = await raw(P.pxSite, "GET", "/shows/nope");
  ok(g1.status === 200 && g2.status === 200 && g3.status === 404, "real apps through nginx: control room /login 200, website /request 200, unknown show 404", [g1.status, g2.status, g3.status]);
  const o1 = await raw(P.pxCr, "OPTIONS", "/api/health"), o2 = await raw(P.pxSite, "OPTIONS", "/api/song-requests", { headers: { origin: "https://evil.example", "access-control-request-method": "POST" } });
  ok(o1.status !== 405 && o2.status !== 405 && !o2.headers["access-control-allow-origin"], "OPTIONS reaches the real apps (not 405) and no CORS allow header appears", { o1: o1.status, o2: o2.status });

  // ---- 4. Host preserved ----
  hits.length = 0;
  await raw(P.pxSpy, "GET", "/host", { headers: { host: "radio.example.test:8443" } });
  ok(hits[0]?.host === "radio.example.test:8443", "the upstream receives the Host header exactly as the client sent it (with port)", hits[0]?.host);
  const loginBody = JSON.stringify({ username: "proxyboss", password: PASSWORD });
  const J = { "content-type": "application/json", "content-length": String(Buffer.byteLength(loginBody)) };
  const l1 = await raw(P.pxCr, "POST", "/api/auth/login", { headers: { ...J, origin: `http://127.0.0.1:${P.pxCr}` }, body: loginBody });
  ok(l1.status === 200 && /cr_session=/.test(String(l1.headers["set-cookie"])), "login through nginx works (Origin matches the preserved Host) and sets the session cookie", { status: l1.status, body: l1.body.slice(0, 80) });
  const l2 = await raw(P.pxCr, "POST", "/api/auth/login", { headers: { ...J, host: "cr.example.test", origin: "http://cr.example.test" }, body: loginBody });
  ok(l2.status === 200, "login with a custom Host and the same Origin works (the proxy does not rewrite Host to the upstream address)", l2.status);
  const l3 = await raw(P.pxCr, "POST", "/api/auth/login", { headers: { ...J, origin: "https://evil.example" }, body: loginBody });
  ok(l3.status === 403 && !l3.headers["set-cookie"], "login with a foreign Origin is still refused (403) through the proxy", l3.status);
  const sr = JSON.stringify({ name: "Priya", title: "Proxy Song", artist: "The Testers", message: "hello", email: "listener@gmail.com" });
  const SJ = { "content-type": "application/json", "content-length": String(Buffer.byteLength(sr)) };
  const s1 = await raw(P.pxSite, "POST", "/api/song-requests", { headers: { ...SJ, origin: `http://127.0.0.1:${P.pxSite}`, "x-forwarded-for": "9.9.9.1" }, body: sr });
  ok(s1.status >= 200 && s1.status < 300, "website song request with a matching Origin is accepted through nginx", { status: s1.status, body: s1.body.slice(0, 120) });
  const s2 = await raw(P.pxSite, "POST", "/api/song-requests", { headers: { ...SJ, origin: "https://evil.example" }, body: sr });
  ok(s2.status === 403, "website song request with a foreign Origin is refused (403) through nginx", s2.status);

  // ---- 5. X-Forwarded-For overwritten ----
  hits.length = 0;
  await raw(P.pxSpy, "GET", "/xff", { headers: { "x-forwarded-for": "1.2.3.4, 5.6.7.8", "x-forwarded-proto": "https" } });
  ok(hits[0]?.xff === "127.0.0.1", "a client-supplied X-Forwarded-For is replaced by the real client address, not appended to", hits[0]?.xff);
  ok(hits[0]?.xfp === "http", "a client-supplied X-Forwarded-Proto is replaced by the scheme nginx really saw", hits[0]?.xfp);
  await raw(P.pxSpy, "GET", "/xff2");
  ok(hits[1]?.xff === "127.0.0.1" && hits[1]?.connection === undefined, "without the header the address is still set, and no Connection header is sent upstream (keepalive)", { xff: hits[1]?.xff, connection: hits[1]?.connection });
  // effect on the real website (TRUST_PROXY=true): spoofed addresses must not give a visitor more than the per-visitor limit (3 per 10 min, one already used)
  const codes = [];
  for (let i = 0; i < 4; i++) codes.push((await raw(P.pxSite, "POST", "/api/song-requests", { headers: { ...SJ, origin: `http://127.0.0.1:${P.pxSite}`, "x-forwarded-for": `10.0.0.${i + 1}, 10.0.1.${i + 1}` }, body: sr })).status);
  ok(codes.some(c => c === 429) && codes.filter(c => c >= 200 && c < 300).length <= 2, "spoofed X-Forwarded-For values do not buy extra song requests: the limit (3 per visitor) still hits through nginx", codes);
} catch (e) {
  failed++; console.log("FAIL - script error:", e instanceof Error ? e.stack : e);
} finally {
  stop(); spy.close();
}
console.log(`\n${n - failed}/${n} checks passed (nginx from apt, not Docker). Logs and config: ${tmp}`);
process.exit(failed ? 1 : 0);
