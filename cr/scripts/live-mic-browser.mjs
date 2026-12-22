// Part 15 (sixth pass): the desk microphone (/live > "Speak from this computer") end to end, in Chromium with a FAKE microphone device, against the
// production build, a REAL local Icecast 2 as the streamer port (user "source"), and real ffmpeg. NOT AzuraCast, NOT a real microphone.
//   PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:live-mic:browser   (needs icecast2 and ffmpeg on PATH; run `npm run build` first)
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import crypto from "node:crypto";
import { createRequire } from "node:module";
import { startAzuraStub } from "./azura-stub.mjs";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const PW = "Test-Password-123!", sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let failed = 0, n = 0; const ok = (c, m, info) => { n++; console.log(`${c ? "PASS" : "FAIL"} ${m}${!c && info !== undefined ? " " + JSON.stringify(info) : ""}`); if (!c) failed++; };
const kids = [];
const stopAll = () => kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } });
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-mic-")); fs.chmodSync(tmp, 0o777);
const ICE = 8190 + Math.floor(Math.random() * 8), SRC_PW = "icepw-" + crypto.randomBytes(6).toString("hex");
fs.writeFileSync(`${tmp}/ice.xml`, `<icecast><limits><sources>4</sources></limits><authentication><source-password>${SRC_PW}</source-password><admin-password>x</admin-password></authentication>
<listen-socket><port>${ICE}</port><bind-address>127.0.0.1</bind-address></listen-socket><security><chroot>0</chroot><changeowner><user>nobody</user><group>nogroup</group></changeowner></security>
<paths><basedir>/usr/share/icecast2</basedir><logdir>${tmp}</logdir><webroot>/usr/share/icecast2/web</webroot><adminroot>/usr/share/icecast2/admin</adminroot></paths><logging><errorlog>error.log</errorlog></logging></icecast>`);
const port = 3500 + Math.floor(Math.random() * 80), port2 = port + 90;
const base = (p) => `http://127.0.0.1:${p}`;
const dbTmp = (k) => { const d = fs.mkdtempSync(path.join(os.tmpdir(), `cr-mic-${k}-`)); return d; };
let stub = null, browser = null;
const mkEnv = (dir, extra) => ({ ...process.env, NODE_ENV: "production", DATA_DIR: dir, DATABASE_URL: `file:${dir}/cr.db`, SESSION_SECRET: "x".repeat(48), SEED_DEMO_DATA: "false",
  AZURACAST_BASE_URL: stub.origin, AZURACAST_STATION_ID: "s", AZURACAST_API_KEY: "STUB-KEY-123", TTS_ENGINE: "demo", ANNOUNCEMENT_BACKEND: "simulated", WORKER_MODE: "off",
  LIVE_SOURCE_HOST: "127.0.0.1", LIVE_SOURCE_PORT: String(ICE), LIVE_SOURCE_MOUNT: "/mic", LIVE_SOURCE_USER: "source", LIVE_SOURCE_PASSWORD: SRC_PW, LIVE_MIC_IDLE_SEC: "4", ...extra });
const mkUser = (env, u, role) => spawnSync("npm", ["run", "create-admin", "--", "--username", u, "--role", role], { env, input: PW + "\n", encoding: "utf8" }).status === 0;
const startApp = async (env, p) => { kids.push(spawn("node_modules/.bin/next", ["start", "-p", String(p), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" })); for (let i = 0; i < 100; i++) { try { if ((await fetch(`${base(p)}/login`)).ok) return true; } catch { /* not up */ } await sleep(300); } return false; };
async function login(url, user, opts = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1366, height: 900 }, permissions: opts.mic ? ["microphone"] : [] }); const page = await ctx.newPage(); page.setDefaultTimeout(12000);
  const bad = []; await page.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(e.effectiveDirective)); });
  page.on("pageerror", (e) => bad.push("pageerror: " + e.message));
  await page.goto(`${url}/login`, { waitUntil: "networkidle" }); await page.fill("#username", user); await page.fill("#password", PW); await page.press("#password", "Enter"); await page.waitForURL(`${url}/`);
  return { ctx, page, bad };
}
const call = (page, method, p) => page.evaluate(async ([m, u]) => { const r = await fetch(u, { method: m }); const t = await r.text(); return { status: r.status, text: t }; }, [method, p]);
const logsOf = (page, action) => page.evaluate(async (a) => { const r = await fetch(`/api/logs?action=${a}&limit=50`); return r.ok ? await r.json() : { status: r.status }; }, action);
// listen to the mount with ffmpeg for `sec` seconds; returns the loudest level (dB) or null when nothing could be read
const listen = (sec) => new Promise((res) => { const f = spawn("ffmpeg", ["-hide_banner", "-t", String(sec), "-i", `http://127.0.0.1:${ICE}/mic`, "-af", "volumedetect", "-f", "null", "-"], { stdio: ["ignore", "ignore", "pipe"] }); let e = ""; f.stderr.on("data", (d) => { e += d; }); f.on("close", () => { const m = /max_volume: (-?[\d.]+) dB/.exec(e); res(m ? Number(m[1]) : null); }); });
try {
  stub = await startAzuraStub();
  kids.push(spawn("icecast2", ["-c", `${tmp}/ice.xml`], { detached: true, stdio: "ignore" })); await sleep(1500);
  const d1 = dbTmp("a"), env1 = mkEnv(d1, {});
  ok(mkUser(env1, "boss", "admin") && mkUser(env1, "boss2", "admin") && mkUser(env1, "opie", "operator") && mkUser(env1, "rjay", "rj"), "users created (two administrators, operator, RJ)");
  ok(await startApp(env1, port), "production server started with the microphone configured");
  browser = await chromium.launch({ args: ["--use-fake-ui-for-media-stream", "--use-fake-device-for-media-stream"] });

  // ---- RJ: sees the page, cannot use the microphone ----
  const rj = await login(base(port), "rjay");
  await rj.page.goto(`${base(port)}/live`, { waitUntil: "networkidle" });
  ok(await rj.page.getByTestId("live-mic-denied").isVisible() && await rj.page.getByTestId("live-mic-start").count() === 0, "RJ without access: no Start button, a plain explanation");
  const st = await call(rj.page, "GET", "/api/live/status");
  ok(st.status === 200 && !/icepw|127\.0\.0\.1|source/.test(st.text), "RJ: status answers and never contains host, user or password", st.text);
  ok((await call(rj.page, "POST", "/api/live/start")).status === 403 && (await call(rj.page, "POST", "/api/live/chunk?session=" + "a".repeat(32))).status === 403 && (await call(rj.page, "POST", "/api/live/stop")).status === 403, "RJ without access: start, chunk and stop are refused (403)");
  const anon = await fetch(`${base(port)}/api/live/start`, { method: "POST", headers: { origin: base(port) } });
  ok(anon.status === 401, "signed out: start is refused (401)", anon.status);
  ok(await listen(2) === null, "nothing is on the mount before anyone starts");
  ok((await call(rj.page, "GET", "/api/live/access")).status === 403, "RJ: cannot see or change who has access (403)");
  await rj.ctx.close();

  // ---- operator: no microphone of their own, but grants it to the RJ ----
  const boss0 = await login(base(port), "opie");
  await boss0.page.goto(`${base(port)}/live`, { waitUntil: "networkidle" });
  ok((await call(boss0.page, "POST", "/api/live/start")).status === 403 && await boss0.page.getByTestId("live-mic-start").count() === 0, "operator: cannot use the microphone (403, no button)");
  await boss0.page.getByTestId("mic-allow-rjay").check();
  await sleep(1000);
  ok(/live_mic_access/.test(JSON.stringify(await logsOf(boss0.page, "live_mic_access"))), "operator allowed the RJ, and it is in the Activity log");

  // ---- the RJ, now allowed, on a phone-sized screen: start through the page ----
  const op = await login(base(port), "rjay", { mic: true });
  await op.page.setViewportSize({ width: 390, height: 844 });
  await op.page.goto(`${base(port)}/live`, { waitUntil: "networkidle" });
  const foreign = await op.ctx.request.post(`${base(port)}/api/live/start`, { headers: { origin: "https://evil.example", cookie: (await op.ctx.cookies()).map((c) => `${c.name}=${c.value}`).join("; ") } }); // the request context does not send the Secure cookie over http by itself
  ok(foreign.status() === 403, "a signed-in RJ's request with a foreign Origin is refused (403)", foreign.status());
  const start = op.page.getByTestId("live-mic-start"); await start.waitFor();
  await start.click();
  ok(await op.page.getByRole("alertdialog").isVisible(), "Start asks for a confirmation first (it goes on air)");
  ok((await call(op.page, "GET", "/api/live/status")).text.includes('"active":false'), "before the confirmation nothing is on");
  await op.page.getByRole("button", { name: "Cancel" }).click();
  ok((await call(op.page, "GET", "/api/live/status")).text.includes('"active":false'), "Cancel starts nothing");
  await start.click(); await op.page.getByRole("button", { name: "Start, ON AIR" }).click();
  await op.page.getByTestId("live-mic-on").waitFor({ timeout: 15000 }).catch(async () => { console.log("page says:", await op.page.getByTestId("live-mic-error").innerText().catch(() => "(no error text)")); console.log("log:", JSON.stringify(await logsOf(op.page, "live_mic_stop")).slice(0, 700)); throw new Error("ON AIR never appeared"); });
  ok(true, "ON AIR is shown with the stop button and a level meter");
  ok(await op.page.getByTestId("live-mic-level").count() === 1, "level meter present");
  await sleep(2500);
  const loud = await listen(5);
  ok(loud !== null && loud > -40, `a listener on the Icecast mount hears the fake microphone (max level ${loud} dB)`, loud);
  const s2 = JSON.parse((await call(op.page, "GET", "/api/live/status")).text);
  ok(s2.active === true && s2.by && s2.mine === true, "status says active, by whom, and that it is mine", s2);
  // a second person cannot start while it is on
  const adm = await login(base(port), "boss", { mic: true });
  const second = await call(adm.page, "POST", "/api/live/start");
  ok(second.status === 409, "a second start while it is on is refused (409)", second);
  const wrongSession = await adm.page.evaluate(async (s) => (await fetch(`/api/live/chunk?session=${s}`, { method: "POST", body: new Uint8Array([1, 2, 3]) })).status, "b".repeat(32));
  ok(wrongSession === 409, "a chunk for a session that is not the running one is refused (409)");
  const dash = await adm.page.goto(`${base(port)}/live`, { waitUntil: "networkidle" });
  ok(dash.ok() && await adm.page.getByTestId("live-mic-busy").isVisible(), "an administrator sees 'in use by ...' with a Switch it off button");
  // stop through the page
  await op.page.getByTestId("live-mic-stop").click();
  await op.page.getByTestId("live-mic-start").waitFor();
  ok(true, "Stop returns the page to the Start button");
  await sleep(1500);
  ok((await call(op.page, "GET", "/api/live/status")).text.includes('"active":false'), "after Stop the server says it is off");
  ok(await listen(3) === null, "after Stop nothing is on the mount");
  const lg = JSON.stringify(await logsOf(adm.page, "live_mic_start")) + JSON.stringify(await logsOf(adm.page, "live_mic_stop"));
  ok(/live_mic_start/.test(lg) && /live_mic_stop/.test(lg) && /rjay/.test(lg), "the Activity log has live_mic_start and live_mic_stop with the RJ's name", lg.slice(0, 300));
  ok(!lg.includes(SRC_PW), "the streamer password is nowhere in the log");

  // ---- idle: the browser goes away without Stop; the server switches off by itself ----
  const op2 = await login(base(port), "rjay", { mic: true });
  await op2.page.goto(`${base(port)}/live`, { waitUntil: "networkidle" });
  await op2.page.getByTestId("live-mic-start").click(); await op2.page.getByRole("button", { name: "Start, ON AIR" }).click(); await op2.page.getByTestId("live-mic-on").waitFor({ timeout: 15000 });
  await sleep(1500);
  await op2.ctx.close(); // tab gone, no Stop
  await sleep(9000);
  ok((await call(adm.page, "GET", "/api/live/status")).text.includes('"active":false'), "tab closed without Stop: the server switched the microphone off by itself (idle limit 4 s in this test)");
  ok(/no audio received/.test(JSON.stringify(await logsOf(adm.page, "live_mic_stop"))), "and logged why");
  ok(await listen(2) === null, "nothing left on the mount after the idle stop");

  // ---- admin can switch off someone else's microphone ----
  const op3 = await login(base(port), "rjay", { mic: true });
  await op3.page.goto(`${base(port)}/live`, { waitUntil: "networkidle" });
  await op3.page.getByTestId("live-mic-start").click(); await op3.page.getByRole("button", { name: "Start, ON AIR" }).click(); await op3.page.getByTestId("live-mic-on").waitFor({ timeout: 15000 });
  await adm.page.goto(`${base(port)}/live`, { waitUntil: "networkidle" });
  await adm.page.getByRole("button", { name: "Switch it off" }).click(); await sleep(2500);
  ok((await call(adm.page, "GET", "/api/live/status")).text.includes('"active":false'), "an administrator switched off the RJ's microphone");
  await op3.page.getByTestId("live-mic-error").waitFor({ timeout: 8000 });
  ok(/switched off by the server/.test(await op3.page.getByTestId("live-mic-error").innerText()) && await op3.page.getByTestId("live-mic-start").isVisible(), "the RJ's page notices, stops recording and says so");
  ok(/switched off by boss/.test(JSON.stringify(await logsOf(adm.page, "live_mic_stop"))), "the log says who switched it off");

  // ---- access removed while on air ----
  await op3.page.getByTestId("live-mic-start").click(); await op3.page.getByRole("button", { name: "Start, ON AIR" }).click(); await op3.page.getByTestId("live-mic-on").waitFor({ timeout: 15000 });
  await sleep(1000);
  await boss0.page.getByTestId("mic-allow-rjay").uncheck(); await sleep(2500);
  ok((await call(adm.page, "GET", "/api/live/status")).text.includes('"active":false'), "removing access switches the running microphone off");
  ok((await call(op3.page, "POST", "/api/live/start")).status === 403, "and the RJ cannot start again (403)");
  ok(/access removed by opie/.test(JSON.stringify(await logsOf(adm.page, "live_mic_stop"))), "the log says why");
  await boss0.ctx.close();

  const csp = [];
  for (const x of [op, adm, op3]) { csp.push(...await x.page.evaluate(() => window.__csp ?? []).catch(() => []), ...x.bad); }
  ok(csp.length === 0, "no CSP violations and no page errors", csp);
  await op.ctx.close(); await adm.ctx.close(); await op3.ctx.close();

  // ---- wrong password: second server ----
  const d2 = dbTmp("b"), env2 = mkEnv(d2, { LIVE_SOURCE_PASSWORD: "wrong-password" });
  ok(mkUser(env2, "boss", "admin") && await startApp(env2, port2), "second server (wrong streamer password) started");
  const bad = await login(base(port2), "boss", { mic: true });
  const r = await call(bad.page, "POST", "/api/live/start");
  ok(r.status === 502 && /refused the user name or password/.test(r.text) && !r.text.includes("wrong-password"), "wrong password: start fails with a clear message, the password is not echoed", r);
  ok(/live_mic_start/.test(JSON.stringify(await logsOf(bad.page, "live_mic_start"))) && /failed/.test(JSON.stringify(await logsOf(bad.page, "live_mic_start"))), "the failed attempt is in the Activity log");
  ok((await call(bad.page, "GET", "/api/live/status")).text.includes('"active":false'), "a failed start leaves nothing on (the next start is not blocked)");
  await bad.ctx.close();
} catch (e) { ok(false, "unexpected error: " + (e?.stack ?? e)); }
finally { try { await browser?.close(); } catch { /* closed */ } await stub?.stop?.(); stopAll(); }
console.log(`${n - failed}/${n} checks passed`); process.exit(failed ? 1 : 0);
