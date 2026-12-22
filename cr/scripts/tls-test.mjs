// TLS termination test: nginx (Ubuntu apt) with a SELF-SIGNED certificate in front of the REAL built control room (production mode).
// Uses deploy/nginx/control-room-tls.conf with only ports, paths, upstream and the redirect port replaced. Needs: nginx, openssl, curl; `npm run build` first.
// Checks the thing that matters: the session cookie has the Secure flag, so sign-in works over HTTPS and does NOT stick over plain HTTP.
// NOT a real certificate, NOT a browser (curl's cookie jar follows the same Secure rule), NOT Docker.
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const CR = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "tls-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = []; const stop = () => kids.forEach(k => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
process.on("exit", stop);
const base = 6500 + Math.floor(Math.random() * 300);
const P = { app: base, http: base + 1, https: base + 2 };
const PASSWORD = "Correct-horse-battery-1";
const sh = (cmd, args, o = {}) => spawnSync(cmd, args, { encoding: "utf8", ...o });
const curl = (args) => sh("curl", ["-sS", "--max-time", "20", ...args]);

try {
  for (const c of ["nginx", "openssl", "curl"]) if (sh(c, ["--version"]).error && sh(c, ["-v"]).error) { console.log(`SKIP: ${c} not on the PATH`); process.exit(2); }
  // 1. self-signed certificate (2 days, SAN for 127.0.0.1 and localhost)
  const key = path.join(tmp, "privkey.pem"), crt = path.join(tmp, "fullchain.pem");
  const g = sh("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost,IP:127.0.0.1", "-keyout", key, "-out", crt]);
  ok(g.status === 0 && fs.existsSync(crt), "self-signed certificate generated", g.stderr);
  fs.chmodSync(key, 0o600);

  // 2. nginx config generated from the shipped file
  let t = fs.readFileSync(path.join(CR, "deploy/nginx/control-room-tls.conf"), "utf8");
  t = t.replace(/cr_app/g, "up_cr").replace("app:3000", `127.0.0.1:${P.app}`).replace("listen 80;", `listen 127.0.0.1:${P.http};`).replace("listen 443 ssl http2;", `listen 127.0.0.1:${P.https} ssl http2;`)
    .replace("https://$host$request_uri", `https://$host:${P.https}$request_uri`).replaceAll("/etc/nginx/tls/fullchain.pem", crt).replaceAll("/etc/nginx/tls/privkey.pem", key)
    .replace("/etc/nginx/block-methods.conf", path.join(CR, "deploy/nginx/block-methods.conf"));
  const conf = path.join(tmp, "nginx.conf");
  fs.writeFileSync(conf, `user root;\nworker_processes 1; daemon off; pid ${tmp}/nginx.pid; error_log ${tmp}/nginx-error.log notice;\nevents { worker_connections 256; }\nhttp { access_log off; client_body_temp_path ${tmp}/c; proxy_temp_path ${tmp}/p; fastcgi_temp_path ${tmp}/f; uwsgi_temp_path ${tmp}/u; scgi_temp_path ${tmp}/s;\n${t}\n}\n`);
  const tt = sh("nginx", ["-t", "-c", conf]);
  ok(tt.status === 0, "nginx -t accepts the TLS config generated from deploy/nginx/control-room-tls.conf", tt.stderr);

  // 3. the real control room in production mode behind it
  const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: `file:${path.join(tmp, "cr.db")}`, SESSION_SECRET: randomBytes(32).toString("hex"),
    WEBSITE_REQUESTS_TOKEN: "", WEBSITE_READ_TOKEN: "", SEED_DEMO_DATA: "false", ANNOUNCEMENT_BACKEND: "simulated", TRUST_PROXY: "true" };
  const made = sh("npm", ["run", "create-admin", "--", "--username", "tlsboss", "--role", "admin"], { cwd: CR, env, input: PASSWORD + "\n" });
  ok(made.status === 0, "administrator created", made.stderr);
  const log = path.join(tmp, "app.log"), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(CR, "node_modules/.bin/next"), ["start", "-p", String(P.app), "-H", "127.0.0.1"], { cwd: CR, env, detached: true, stdio: ["ignore", out, out] }));
  let up = false; for (let i = 0; i < 100 && !up; i++) { try { up = (await fetch(`http://127.0.0.1:${P.app}/login`)).status === 200; } catch { /* not yet */ } if (!up) await sleep(300); }
  ok(up, "control room (production) is up", fs.readFileSync(log, "utf8").slice(-400));
  kids.push(spawn("nginx", ["-c", conf], { detached: true, stdio: "ignore" }));
  for (let i = 0; i < 50; i++) { if (curl(["-k", "-o", "/dev/null", `https://127.0.0.1:${P.https}/login`]).status === 0) break; await sleep(200); }

  const H = `https://127.0.0.1:${P.https}`, body = JSON.stringify({ username: "tlsboss", password: PASSWORD }), jar = path.join(tmp, "jar.txt");

  // 4. certificate handling
  const strict = curl(["-o", "/dev/null", `${H}/login`]);
  ok(strict.status === 60, "without trusting the certificate curl refuses it (exit 60: self-signed is not trusted by default)", strict.status);
  const trusted = curl(["--cacert", crt, "-o", "/dev/null", "-w", "%{http_code}", `${H}/login`]);
  ok(trusted.status === 0 && trusted.stdout === "200", "with the certificate trusted, /login over HTTPS answers 200", { s: trusted.status, o: trusted.stdout });
  const hdr = curl(["--cacert", crt, "-D", "-", "-o", "/dev/null", `${H}/login`]).stdout;
  ok(/strict-transport-security: max-age=\d+/i.test(hdr), "HSTS header is sent over HTTPS");
  const oldTls = sh("openssl", ["s_client", "-connect", `127.0.0.1:${P.https}`, "-tls1_1"], { input: "", timeout: 15000 });
  ok(!/Cipher is [A-Z0-9-]+/.test(oldTls.stdout + oldTls.stderr) || /Cipher is \(NONE\)/.test(oldTls.stdout + oldTls.stderr), "TLS 1.1 is refused");
  const tls12 = sh("openssl", ["s_client", "-connect", `127.0.0.1:${P.https}`, "-tls1_2"], { input: "", timeout: 15000 });
  ok(/Protocol\s*:\s*TLSv1\.2/.test(tls12.stdout + tls12.stderr), "TLS 1.2 is accepted");
  const tls13 = sh("openssl", ["s_client", "-connect", `127.0.0.1:${P.https}`, "-tls1_3"], { input: "", timeout: 15000 });
  // OpenSSL 3.0.13 prints "New, TLSv1.3, Cipher is ..." and no "Protocol :" line for 1.3 (session 38); accept either form, still requires TLSv1.3 to be negotiated.
  ok(/Protocol\s*:\s*TLSv1\.3/.test(tls13.stdout + tls13.stderr) || /New, TLSv1\.3, Cipher is [A-Z0-9_-]+/.test(tls13.stdout + tls13.stderr), "TLS 1.3 is accepted");

  // 5. plain HTTP redirects to HTTPS
  const red = curl(["-D", "-", "-o", "/dev/null", `http://127.0.0.1:${P.http}/login`]).stdout;
  ok(/^HTTP\/1\.1 301/m.test(red) && new RegExp(`location: https://127\\.0\\.0\\.1:${P.https}/login`, "i").test(red), "plain HTTP is redirected (301) to the HTTPS address", red.slice(0, 200));

  // 6. sign-in over HTTPS: Secure cookie, then an authenticated call works
  const login = curl(["--cacert", crt, "-c", jar, "-D", "-", "-o", "/dev/null", "-H", "content-type: application/json", "-H", `origin: ${H}`, "-d", body, `${H}/api/auth/login`]).stdout;
  const sc = (login.match(/^set-cookie:.*cr_session=.*$/im) || [""])[0];
  ok(/^HTTP\/[\d.]+ 200/m.test(login), "sign-in through HTTPS answers 200", login.slice(0, 200));
  ok(/;\s*secure/i.test(sc) && /httponly/i.test(sc) && /samesite=lax/i.test(sc), "session cookie carries Secure, HttpOnly and SameSite=Lax", sc.replace(/=[^;]+/, "=<hidden>"));
  const authed = curl(["--cacert", crt, "-b", jar, "-o", "/dev/null", "-w", "%{http_code}", `${H}/api/station`]);
  ok(authed.stdout === "200", "with the Secure cookie over HTTPS an authenticated API call answers 200", authed.stdout);
  const anon = curl(["--cacert", crt, "-o", "/dev/null", "-w", "%{http_code}", `${H}/api/station`]);
  ok(anon.stdout === "401", "the same call without the cookie answers 401", anon.stdout);

  // 7. the Secure cookie is NOT sent over plain HTTP to a non-local name (what a browser does), so sign-in over HTTP does not stick.
  //    curl and browsers treat 127.0.0.1/localhost as a trusted context and DO send Secure cookies there, so a made-up host name is mapped to 127.0.0.1.
  const jar2 = path.join(tmp, "jar2.txt"), R = ["--resolve", `cr.example.test:${P.app}:127.0.0.1`], U = `http://cr.example.test:${P.app}`;
  const l2 = curl([...R, "-c", jar2, "-o", "/dev/null", "-w", "%{http_code}", "-H", "content-type: application/json", "-H", `origin: ${U}`, "-d", body, `${U}/api/auth/login`]);
  const over = curl([...R, "-b", jar2, "-o", "/dev/null", "-w", "%{http_code}", `${U}/api/station`]);
  ok(l2.stdout === "200" && over.stdout === "401", "over plain HTTP to a real-looking host name the Secure cookie is rejected or not sent back (curl, like a browser, refuses it), so the call is 401 (sign-in only works behind TLS)", { login: l2.stdout, call: over.stdout });

  // 8. Origin check still works through TLS; unusual methods blocked
  const bad = curl(["--cacert", crt, "-o", "/dev/null", "-w", "%{http_code}", "-H", "content-type: application/json", "-H", "origin: https://evil.example", "-d", body, `${H}/api/auth/login`]);
  ok(bad.stdout === "403", "sign-in with a foreign Origin is refused (403) through TLS", bad.stdout);
  const tr = curl(["--cacert", crt, "-X", "TRACE", "-o", "/dev/null", "-w", "%{http_code}", `${H}/`]);
  ok(tr.stdout === "405", "TRACE is answered 405 by nginx over TLS", tr.stdout);

  // 9. logout clears the session
  const lo = curl(["--cacert", crt, "-b", jar, "-c", jar, "-o", "/dev/null", "-w", "%{http_code}", "-X", "POST", "-H", `origin: ${H}`, `${H}/api/auth/logout`]);
  const after = curl(["--cacert", crt, "-b", jar, "-o", "/dev/null", "-w", "%{http_code}", `${H}/api/station`]);
  ok(lo.stdout.startsWith("2") && after.stdout === "401", "logout over HTTPS ends the session (next call 401)", { logout: lo.stdout, after: after.stdout });
} catch (e) { failed++; console.log("FAIL - unexpected error:", String(e)); }
finally { stop(); try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* ignore */ } }
console.log(failed ? `\n${failed} FAILED of ${n}` : `\nall ${n} TLS checks passed`);
process.exit(failed ? 1 : 0);
