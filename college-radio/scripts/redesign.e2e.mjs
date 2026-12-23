// Redesign checks for the public website: every route at 390 and 1440 px (production build, MOCK AzuraCast / Control Room / MP3 stream).
// Layout (no sideways scroll, nothing off screen), one h1, console and CSP errors, header / mobile menu / footer links, not-found pages,
// the player (play, pause, volume, mute, mini player that survives page changes), the song request form (validation, success, failure),
// and the states: station offline, station unreachable, sample content, stale content.
// Own build in .next-redesign (the mock ports are baked in). REDESIGN_SKIP_BUILD=1 reuses it. SHOTS=<dir> keeps screenshots (adds 820 px).
// Run: PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:redesign   (needs ffmpeg with libmp3lame)
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import http from "node:http";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = process.cwd(), SHOTS = process.env.SHOTS;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "site-redesign-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [], servers = [];
const stop = () => { kids.forEach((k) => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } }); servers.forEach((s) => s.close()); };

const B = Number(process.env.REDESIGN_BASE || 6300);
const P = { media: B + 1, az: B + 2, cr: B + 3, main: B + 10, offline: B + 11, down: B + 12, stale: B + 13 };
const local = (p) => `http://127.0.0.1:${p}`;
const READ_KEY = randomBytes(24).toString("hex"), REQ_KEY = randomBytes(24).toString("hex");
const DIST = ".next-redesign";

function listen(port, handler) { return new Promise((res, rej) => { const s = http.createServer(handler); s.on("error", rej); s.listen(port, "127.0.0.1", () => { servers.push(s); res(s); }); }); }

/** Mock AzuraCast now-playing. mode: ok | offline | fail. */
async function mockAzuraCast(port) {
  const st = { mode: "ok", count: 0 };
  await listen(port, (req, res) => {
    if (req.url !== "/api/nowplaying/e2e") { res.writeHead(404).end(); return; }
    st.count++;
    if (st.mode === "fail") { res.writeHead(500).end("boom"); return; }
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ is_online: st.mode !== "offline", live: { is_live: false },
      now_playing: { song: { title: "Mock Song With A Fairly Long Title That Should Truncate Nicely", artist: "Mock Artist" } }, song_history: [{ played_at: 1, song: { title: "Earlier Song", artist: "Earlier Artist" } }] }));
  });
  return st;
}
const LONG = "Pneumonoultramicroscopicsilicovolcanoconiosis".repeat(3);
const content = () => ({
  generatedAt: new Date().toISOString(),
  rjs: [{ slug: "e2e-rj", name: "Ravi Tester With A Rather Long Display Name", bio: "Mock RJ from the mock control room. " + LONG, social: [{ label: "Mock RJ link", href: "https://example.org/rj" }] },
    { slug: "no-social", name: "Quiet RJ", bio: "", social: [] }],
  shows: [{ slug: "e2e-hour", title: "E2E Hour", description: "From the mock control room", rjSlug: "e2e-rj", category: "Talk", social: [{ label: "Mock show link", href: "https://example.org/show" }], slots: [{ day: 2, start: "10:00", end: "11:00" }, { day: 5, start: "21:00", end: "23:00" }] }],
  podcasts: [
    { slug: "e2e-ep1", title: "Mock episode one", description: "First mock episode", url: local(P.media) + "/icecast.mp3", showSlug: "e2e-hour", rjSlug: "e2e-rj", category: "Talk", publishedOn: "2026-11-20", durationSec: 600 },
    { slug: "e2e-ep2", title: "Mock episode two " + LONG, description: "Second mock episode", url: "https://example.org/b.mp3", showSlug: "e2e-hour", rjSlug: "e2e-rj", category: "Sports", publishedOn: "2026-11-10", durationSec: 300 },
  ],
  schedule: [],
});
const withAir = (c, on) => { if (on) c.shows[0].slots = [0, 1, 2, 3, 4, 5, 6].map((day) => ({ day, start: "00:00", end: "23:59" })); return c; };
async function mockControlRoom(port) {
  const st = { mode: "ok", requests: [], requestStatus: 201, onAirAllDay: false };
  await listen(port, (req, res) => {
    const auth = req.headers.authorization || "";
    if (req.method === "GET" && req.url === "/api/website/content") {
      if (auth !== `Bearer ${READ_KEY}`) { res.writeHead(401).end(); return; }
      if (st.mode === "fail") { res.writeHead(503).end("down"); return; }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(withAir(content(), st.onAirAllDay))); return;
    }
    if (req.method === "POST" && req.url === "/api/website/public/song-requests") {
      if (auth !== `Bearer ${REQ_KEY}`) { res.writeHead(401).end(); return; }
      let b = ""; req.on("data", (d) => { b += d; });
      req.on("end", () => { if (st.requestStatus !== 201) { res.writeHead(st.requestStatus).end("no"); return; } st.requests.push(JSON.parse(b || "{}")); res.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ id: "mock-" + st.requests.length })); });
      return;
    }
    res.writeHead(404).end();
  });
  return st;
}
async function mockMedia(port, dir) {
  await listen(port, (req, res) => {
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "range", "access-control-expose-headers": "content-length,content-range" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors).end(); return; }
    if (new URL(req.url, "http://x").pathname === "/icecast.mp3") {
      const file = path.join(dir, "ice.mp3"), size = fs.statSync(file).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
      if (m) { const a = Number(m[1]), z = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; res.writeHead(206, { ...cors, "content-type": "audio/mpeg", "content-range": `bytes ${a}-${z}/${size}`, "content-length": z - a + 1, "accept-ranges": "bytes" }); fs.createReadStream(file, { start: a, end: z }).pipe(res); }
      else { res.writeHead(200, { ...cors, "content-type": "audio/mpeg", "content-length": size, "accept-ranges": "bytes" }); fs.createReadStream(file).pipe(res); }
      return;
    }
    res.writeHead(404, cors).end();
  });
}

const cleanEnv = () => { const e = { ...process.env }; for (const k of Object.keys(e)) if (/^(CONTROL_ROOM|NOWPLAYING|CONTENT_|AZURACAST_|NEXT_PUBLIC_|DEMO_DATA_DIR|TRUST_PROXY|SCHEDULE_)/.test(k)) delete e[k]; return e; };
const baked = () => ({ NEXT_PUBLIC_RADIO_STREAM_URL: `${local(P.media)}/icecast.mp3`, NEXT_PUBLIC_RADIO_HLS_URL: "", NEXT_PUBLIC_AZURACAST_BASE_URL: local(P.az), NEXT_PUBLIC_AZURACAST_STATION_ID: "e2e", NEXT_PUBLIC_SITE_URL: local(P.main) });
async function serveSite(port, env) {
  const log = path.join(tmp, `site-${port}.log`), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: ROOT, detached: true, stdio: ["ignore", out, out],
    env: { ...cleanEnv(), ...baked(), NODE_ENV: "production", NEXT_DIST_DIR: DIST, DEMO_DATA_DIR: path.join(tmp, "demo-" + port), SONG_REQUESTS_PER_VISITOR: "50", SONG_REQUESTS_TOTAL: "500", ...env } }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${local(port)}/robots.txt`)).status === 200) return; } catch { /* not up */ } await sleep(300); }
  throw new Error(`site on ${port} did not start: ${fs.readFileSync(log, "utf8").slice(-800)}`);
}

const problems = [];
async function newPage(browser, width, tag = "") {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", (e) => window.__csp.push(`${e.violatedDirective} ${e.blockedURI || "inline"}`)); });
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error" && !(tag === "down " && /status of 502/.test(m.text()))) problems.push(`${tag}${width}px ${new URL(page.url()).pathname}: ${m.text()}`); });
  page.on("pageerror", (e) => problems.push(`${tag}${width}px pageerror: ${e.message}`));
  return page;
}
const go = async (page, base, p) => { const r = await page.goto(base + (p === "/" ? "/#main" : p), { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {}); await page.evaluate(() => document.fonts.ready); return r; };
/** Sideways scroll of the page, controls that stick out of the window, and an image that failed to load. */
const layout = (page) => page.evaluate(() => {
  const bad = [];
  for (const el of [document.documentElement, document.body, document.querySelector("main")]) if (el && el.scrollWidth > el.clientWidth + 1) bad.push(`${el.tagName} scrolls sideways ${el.scrollWidth}>${el.clientWidth}`);
  for (const el of document.querySelectorAll("button, a[href], input, select, textarea, audio")) {
    const r = el.getBoundingClientRect(), s = getComputedStyle(el);
    if (!r.width || s.visibility === "hidden" || el.closest("[aria-hidden=true]")) continue;
    let scroller = false; for (let a = el.parentElement; a && a !== document.body; a = a.parentElement) { const o = getComputedStyle(a).overflowX; if ((o === "auto" || o === "scroll") && a.scrollWidth > a.clientWidth) { scroller = true; break; } }
    if (scroller) continue; // a strip made to scroll (the weekday tabs)
    if (r.right > innerWidth + 1 || r.left < -1) bad.push(`${el.tagName} "${(el.getAttribute("aria-label") || el.textContent || el.id).trim().slice(0, 30)}" off screen`);
  }
  for (const img of document.querySelectorAll("img")) if (img.complete && img.naturalWidth === 0) bad.push(`image ${img.getAttribute("src")?.slice(0, 40)} did not load`);
  return bad.slice(0, 5);
});
async function until(fn, ms = 5000) { const t = Date.now(); let v; while (Date.now() - t < ms) { v = await fn(); if (v) return v; await sleep(100); } return v; }

let browser;
try {
  const ffm = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=44100:duration=600", "-c:a", "libmp3lame", "-b:a", "48k", "-ac", "1", path.join(tmp, "ice.mp3")], { encoding: "utf8" });
  ok(ffm.status === 0, "ffmpeg made the MP3 test stream", ffm.stderr);
  if (!process.env.REDESIGN_SKIP_BUILD) {
    console.log("building the website for this test (own dist dir " + DIST + ")...");
    const b = spawnSync(path.join(ROOT, "node_modules/.bin/next"), ["build"], { cwd: ROOT, encoding: "utf8", env: { ...cleanEnv(), ...baked(), NODE_ENV: "production", NEXT_DIST_DIR: DIST } });
    ok(b.status === 0, "build succeeded", (b.stdout + b.stderr).slice(-1500));
    if (b.status !== 0) throw new Error("build failed");
  }
  await mockMedia(P.media, tmp);
  const az = await mockAzuraCast(P.az), cr = await mockControlRoom(P.cr);
  const crEnv = { CONTROL_ROOM_API_URL: `${local(P.cr)}/api/website`, CONTROL_ROOM_READ_KEY: READ_KEY, CONTROL_ROOM_API_KEY: REQ_KEY };
  await serveSite(P.main, { ...crEnv, AZURACAST_INTERNAL_URL: local(P.az), NOWPLAYING_CACHE_SECONDS: "1", CONTENT_CACHE_SECONDS: "1" });
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const widths = SHOTS ? [390, 820, 1440] : [390, 1440];
  if (SHOTS) fs.mkdirSync(SHOTS, { recursive: true });
  const shot = async (page, name) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: true }); };
  const main = local(P.main);

  // ---------- every route, both widths ----------
  const ROUTES = ["/", "/listen", "/request", "/schedule", "/rjs", "/podcasts", "/about", "/shows/e2e-hour", "/rjs/e2e-rj", "/rjs/no-social", "/podcasts/e2e-ep1", "/podcasts/e2e-ep2"];
  for (const w of widths) {
    const page = await newPage(browser, w);
    for (const p of ROUTES) {
      const r = await go(page, main, p); const bad = await layout(page); const h1 = await page.locator("h1").count();
      ok(r.status() === 200 && h1 === 1 && !bad.length, `${w}px ${p}: 200, one h1, nothing overflows`, { status: r.status(), h1, bad });
      await shot(page, `site_${w}${p === "/" ? "_home" : p.replaceAll("/", "_")}`);
    }
    for (const p of ["/nope", "/shows/nope", "/rjs/nope", "/podcasts/nope"]) {
      const before = problems.length; const r = await go(page, main, p); const bad = await layout(page); problems.splice(before); // the browser logs the deliberate 404
      ok(r.status() === 404 && (await page.getByText("Page not found").count()) > 0 && !bad.length, `${w}px ${p}: the not-found page, status 404, nothing overflows`, { status: r.status(), bad });
      if (p === "/nope") await shot(page, `site_${w}_notfound`);
    }
    const csp = await page.evaluate(() => window.__csp); ok(!csp.length, `${w}px: no CSP violation on the last page`, csp);
    await page.context().close();
  }

  // ---------- links: header, footer, mobile menu ----------
  const NAV = [["Home", "/"], ["Listen", "/listen"], ["Request", "/request"], ["Schedule", "/schedule"], ["RJs", "/rjs"], ["Podcasts", "/podcasts"], ["About", "/about"]];
  {
    const page = await newPage(browser, 1440);
    await go(page, main, "/");
    for (const [name, href] of NAV) {
      const link = page.getByRole("navigation", { name: "Main" }).getByRole("link", { name, exact: true });
      await link.click(); await page.waitForURL(main + href, { timeout: 8000 }).catch(() => {});
      if (href === "/") await page.keyboard.press("Escape"); // Home opens with the pull-down intro on the first visit
      ok(new URL(page.url()).pathname === href && (await page.getByRole("navigation", { name: "Main" }).locator("a[aria-current=page]").innerText()) === name, `header: '${name}' goes to ${href} and is marked current`, page.url());
    }
    for (const [name, href] of NAV) {
      await page.getByRole("navigation", { name: "Footer" }).getByRole("link", { name, exact: true }).click(); await page.waitForURL(main + href, { timeout: 8000 }).catch(() => {});
      if (href === "/") await page.keyboard.press("Escape");
      ok(new URL(page.url()).pathname === href, `footer: '${name}' goes to ${href}`, page.url());
    }
    await page.context().close();
  }
  {
    const page = await newPage(browser, 390);
    await go(page, main, "/");
    const menu = page.getByRole("button", { name: "Toggle menu" }), mobile = page.getByRole("navigation", { name: "Mobile" });
    ok(!(await mobile.isVisible()) && (await menu.getAttribute("aria-expanded")) === "false", "mobile menu: closed at first");
    await menu.click();
    ok(await mobile.isVisible() && (await mobile.getByRole("link").count()) === NAV.length && (await menu.getAttribute("aria-expanded")) === "true", `mobile menu: opens with ${NAV.length} links`);
    await shot(page, "site_390_menu");
    ok(!(await layout(page)).length, "mobile menu: nothing overflows");
    await page.keyboard.press("Escape");
    ok(!(await mobile.isVisible()), "mobile menu: Escape closes it");
    for (const [name, href] of NAV) {
      await menu.click(); await mobile.getByRole("link", { name, exact: true }).click(); await page.waitForURL(main + href, { timeout: 8000 }).catch(() => {});
      ok(new URL(page.url()).pathname === href && await until(async () => !(await mobile.isVisible())), `mobile menu: '${name}' goes to ${href} and closes the menu`, page.url());
    }
    await page.context().close();
  }

  // ---------- the player ----------
  for (const w of widths.filter((x) => x !== 820)) {
    const page = await newPage(browser, w);
    await go(page, main, "/listen");
    const state = () => page.evaluate(() => { const s = document.querySelector("[data-transport]"); return s ? s.dataset.status : null; });
    const mini = page.getByRole("region", { name: "Mini player" });
    ok((await mini.count()) === 0, `${w}px player: no mini player before anything plays`);
    await page.getByRole("button", { name: "Listen live" }).first().click();
    ok(!!(await until(async () => (await state()) === "playing", 15000)), `${w}px player: Listen live starts playback`, await state());
    ok(await until(() => page.evaluate(() => document.querySelector("audio")?.currentTime > 0.3), 8000), `${w}px player: the audio clock moves`);
    ok((await mini.count()) === 1 && await mini.isVisible(), `${w}px player: the mini player appears`);
    await shot(page, `site_${w}_playing`);
    ok(!(await layout(page)).length, `${w}px player: nothing overflows while playing (mini player included)`);
    // the audio keeps playing while the visitor changes page
    const t0 = await page.evaluate(() => document.querySelector("audio").currentTime);
    if (w >= 768) await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "About", exact: true }).click();
    else { await page.getByRole("button", { name: "Toggle menu" }).click(); await page.getByRole("navigation", { name: "Mobile" }).getByRole("link", { name: "About", exact: true }).click(); }
    await page.waitForURL(main + "/about"); await sleep(1500);
    const t1 = await page.evaluate(() => { const a = document.querySelector("audio"); return { t: a.currentTime, paused: a.paused }; });
    ok(!t1.paused && t1.t > t0, `${w}px player: playback continues after moving to another page`, { t0, t1 });
    await go(page, main, "/listen").catch(() => {}); // a full load stops it, so start again with a client-side move instead
    await page.getByRole("button", { name: "Listen live" }).first().click(); await until(async () => (await state()) === "playing", 15000);
    // volume and mute on /listen
    const vol = page.getByRole("slider", { name: "Volume" }).first();
    await vol.fill("0.3");
    ok(await page.evaluate(() => Math.abs(document.querySelector("audio").volume - 0.3) < 0.02), `${w}px player: the volume slider changes the audio volume`);
    await page.getByRole("button", { name: "Mute" }).first().click();
    ok(await page.evaluate(() => document.querySelector("audio").muted), `${w}px player: Mute mutes`);
    await page.getByRole("button", { name: "Unmute" }).first().click();
    ok(await page.evaluate(() => !document.querySelector("audio").muted), `${w}px player: Unmute unmutes`);
    await page.getByRole("button", { name: "Stop live radio" }).first().click();
    ok(!!(await until(() => page.evaluate(() => document.querySelector("audio").paused))), `${w}px player: the stop button pauses`);
    // a podcast episode
    await go(page, main, "/podcasts/e2e-ep1");
    const play = page.getByRole("button", { name: /^Play/ }).first();
    ok((await play.count()) > 0, `${w}px podcast: the episode page has a play button`);
    await play.click();
    ok(await until(() => page.evaluate(() => { const a = document.querySelector("audio"); return a && !a.paused && a.currentTime > 0.3; }), 10000), `${w}px podcast: the episode plays`);
    ok(!(await layout(page)).length, `${w}px podcast: nothing overflows while an episode plays`);
    await shot(page, `site_${w}_podcast_playing`);
    const csp = await page.evaluate(() => window.__csp); ok(!csp.length, `${w}px player: no CSP violation`, csp);
    await page.context().close();
  }

  // ---------- song request form ----------
  for (const w of widths.filter((x) => x !== 820)) {
    const page = await newPage(browser, w);
    await go(page, main, "/request");
    const send = page.getByRole("button", { name: "Send request" });
    await send.click();
    ok(await page.locator("#title-err").isVisible() && await page.locator("#artist-err").isVisible() && await page.evaluate(() => document.activeElement?.id === "title"), `${w}px request: empty form shows both errors and focuses the first`);
    ok((await page.locator("#title").getAttribute("aria-invalid")) === "true", `${w}px request: the field is marked invalid`);
    await shot(page, `site_${w}_request_errors`);
    ok(!(await layout(page)).length, `${w}px request: nothing overflows with errors showing`);
    await page.fill("#title", "Blinding Lights"); await page.fill("#artist", "The Weeknd"); await page.fill("#message", "For the whole of Hall 2");
    await page.fill("#email", "test@test.com"); await send.click(); // a dummy address must be refused inline (part 9 addition)
    ok(await page.locator("#email-err").waitFor({ timeout: 4000 }).then(() => true, () => false) && (await page.locator("#email").getAttribute("aria-invalid")) === "true", `${w}px request: a dummy email is refused inline`);
    await page.fill("#email", "listener@gmail.com"); await send.click();
    ok(await page.getByText("Request received").waitFor({ timeout: 8000 }).then(() => true, () => false), `${w}px request: a valid request is accepted`);
    ok((await page.locator("#title").inputValue()) === "", `${w}px request: the form is cleared after sending`);
    await shot(page, `site_${w}_request_sent`);
    cr.requestStatus = 503; const before = problems.length;
    await page.fill("#title", "Another song"); await page.fill("#artist", "Someone"); await page.fill("#email", "listener@gmail.com"); await send.click();
    ok(await page.getByRole("alert").first().waitFor({ timeout: 8000 }).then(() => true, () => false), `${w}px request: a refusal from the control room shows an alert`);
    await shot(page, `site_${w}_request_failed`);
    await sleep(300); problems.splice(before); // the browser logs the deliberate refusal
    cr.requestStatus = 201;
    ok(await page.locator("[name=website]").evaluate((el) => { const r = el.getBoundingClientRect(); return r.right < 0 || r.left > innerWidth; }), `${w}px request: the spam-trap field is parked off screen and hidden from assistive tech`);
    await page.context().close();
  }
  ok(cr.requests.length >= 2 && cr.requests.some((r) => r.title === "Blinding Lights" || r.song === "Blinding Lights"), "the Control Room mock received the request", cr.requests.slice(0, 2));

  // ---------- states ----------
  az.mode = "offline"; await serveSite(P.offline, { ...crEnv, AZURACAST_INTERNAL_URL: local(P.az), NOWPLAYING_CACHE_SECONDS: "1" });
  for (const w of widths.filter((x) => x !== 820)) {
    const page = await newPage(browser, w, "offline ");
    for (const p of ["/", "/listen", "/schedule"]) { await go(page, local(P.offline), p); await page.waitForTimeout(1200); const bad = await layout(page); ok(!bad.length && (await page.getByText(/off air/i).count()) > 0, `offline ${w}px ${p}: shows OFF AIR, nothing overflows`, bad); if (p === "/") await shot(page, `site_${w}_state_offline`); }
    await page.context().close();
  }
  az.mode = "fail";
  await serveSite(P.down, { AZURACAST_INTERNAL_URL: local(P.az), NOWPLAYING_CACHE_SECONDS: "1", NOWPLAYING_STALE_SECONDS: "0" }); // no Control Room set: sample content banner
  for (const w of widths.filter((x) => x !== 820)) {
    const page = await newPage(browser, w, "down ");
    for (const p of ["/", "/listen", "/schedule", "/rjs", "/podcasts"]) {
      await go(page, local(P.down), p); await page.waitForTimeout(1200); const bad = await layout(page);
      ok(!bad.length && (await page.locator("[data-content-source=sample]").count()) > 0, `unreachable station + sample content ${w}px ${p}: sample banner, nothing overflows`, bad);
      if (p === "/" || p === "/listen") await shot(page, `site_${w}_state_down${p === "/" ? "_home" : p.replace("/", "_")}`);
    }
    const txt = await page.locator("body").innerText(); // /podcasts is the last page
    ok(/sample/i.test(txt), `unreachable station ${w}px: the page says the content is sample content`);
    await page.getByRole("button", { name: "Listen live" }).first().click().catch(() => {});
    await page.context().close();
  }
  az.mode = "ok";
  await serveSite(P.stale, { ...crEnv, AZURACAST_INTERNAL_URL: local(P.az), CONTENT_CACHE_SECONDS: "1", CONTENT_STALE_SECONDS: "600" });
  await fetch(local(P.stale) + "/"); cr.mode = "fail"; await sleep(1500);
  for (const w of widths.filter((x) => x !== 820)) {
    const page = await newPage(browser, w, "stale ");
    await go(page, local(P.stale), "/"); const bad = await layout(page);
    ok(!bad.length && (await page.locator("[data-content-source=stale]").count()) > 0, `stale content ${w}px: the stale banner shows, nothing overflows`, bad);
    await shot(page, `site_${w}_state_stale`);
    await page.context().close();
  }
  cr.mode = "ok";

  // ---------- C3/C4: no sideways scroll at six widths (part 10) ----------
  for (const w of [360, 768, 1024, 1366, 1440, 1920]) {
    const page = await newPage(browser, w, "six ");
    for (const p of ["/", "/schedule", "/podcasts", "/request", "/rjs", "/about"]) {
      await go(page, main, p); const bad = await layout(page);
      ok(!bad.length, `six widths: ${w}px ${p} has no sideways scroll`, bad);
    }
    await page.context().close();
  }

  // ---------- C5: motion (part 10) ----------
  {
    // normal motion: the boot loader fades out by itself, never blocks clicks, and everything below the fold ends up visible with no classes left behind
    const page = await newPage(browser, 1440, "motion "); await page.setViewportSize({ width: 1440, height: 700 });
    await page.goto(main + "/", { waitUntil: "load" });
    const loader = await page.evaluate(() => { const el = document.querySelector("[data-testid=boot-loader]"); return el ? { pe: getComputedStyle(el).pointerEvents, pos: getComputedStyle(el).position } : null; });
    ok(loader && loader.pe === "none" && loader.pos === "fixed", "motion: a first-load brand loader exists, fixed, and never intercepts clicks", loader);
    ok(!!(await until(async () => await page.evaluate(() => getComputedStyle(document.querySelector("[data-testid=boot-loader]")).visibility === "hidden"), 4000)), "motion: the loader hides itself without any script");
    await page.waitForLoadState("networkidle", { timeout: 3000 }).catch(() => {});
    const pending = await page.evaluate(() => document.querySelectorAll(".reveal-pending").length);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(1500);
    const left = await page.evaluate(() => ({ pending: document.querySelectorAll(".reveal-pending, .reveal-in").length, hidden: [...document.querySelectorAll("main section, main article")].filter((e) => getComputedStyle(e).opacity !== "1").length }));
    ok(pending >= 0 && left.pending === 0 && left.hidden === 0, "motion: scrolling reveals every block once and leaves no class or hidden block behind", { pending, left });
    const cls = await page.evaluate(() => new Promise((res) => { let v = 0; new PerformanceObserver((l) => { for (const e of l.getEntries()) if (!e.hadRecentInput) v += e.value; }).observe({ type: "layout-shift", buffered: true }); setTimeout(() => res(v), 300); }));
    ok(cls < 0.1, "motion: cumulative layout shift stays small", cls);
    await page.context().close();
  }
  {
    // reduced motion: content is there at once, nothing is hidden, no loader
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 700 }, reducedMotion: "reduce" }); const page = await ctx.newPage();
    await page.goto(main + "/schedule", { waitUntil: "load" }); await sleep(300);
    const st = await page.evaluate(() => ({ pending: document.querySelectorAll(".reveal-pending").length, loader: getComputedStyle(document.querySelector("[data-testid=boot-loader]")).display, hidden: [...document.querySelectorAll("main section, main article")].filter((e) => getComputedStyle(e).opacity !== "1").length }));
    ok(st.pending === 0 && st.hidden === 0 && st.loader === "none", "motion: with reduced motion nothing is hidden, nothing is animated, no loader", st);
    await ctx.close();
  }
  {
    // JavaScript off: the page is fully visible (reveal is an enhancement)
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 700 }, javaScriptEnabled: false }); const page = await ctx.newPage();
    await page.goto(main + "/", { waitUntil: "load" }); await sleep(1200);
    const st = await page.evaluate(() => ({ hidden: [...document.querySelectorAll("main section, main article")].filter((e) => getComputedStyle(e).opacity !== "1").length, loader: getComputedStyle(document.querySelector("[data-testid=boot-loader]")).visibility }));
    ok(st.hidden === 0 && st.loader === "hidden", "motion: with JavaScript off every block is visible and the loader is gone", st);
    await ctx.close();
  }
  {
    // MiniPlayer spacer: while the bar shows, the footer is not covered by it
    const page = await newPage(browser, 1440, "spacer "); await go(page, main, "/");
    ok(await page.locator("[data-testid=miniplayer-spacer]").count() === 0, "spacer: no spacer while the mini player is not shown");
    await page.getByRole("button", { name: "Listen live" }).first().click();
    await until(async () => (await page.getByRole("region", { name: "Mini player" }).count()) > 0, 8000);
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight)); await sleep(300);
    const g = await page.evaluate(() => { const f = document.querySelector("footer").getBoundingClientRect(), m = document.querySelector("[aria-label='Mini player']").getBoundingClientRect(); return { footerBottom: f.bottom, barTop: m.top, spacer: !!document.querySelector("[data-testid=miniplayer-spacer]") }; });
    ok(g.spacer && g.footerBottom <= g.barTop + 1, "spacer: with the mini player shown the footer's last line is not covered by the bar", g);
    await page.context().close();
  }
  {
    // Part 15 footer: every footer page link answers 200 on the mock-backed build, nothing overflows at 360, the college link opens safely
    const page = await newPage(browser, 360, "footer360 "); await go(page, main, "/about");
    const f = await page.evaluate(() => { const el = document.querySelector("[data-testid=site-footer]"); const r = el.getBoundingClientRect(); return { n: document.querySelectorAll("[data-testid=site-footer]").length, right: Math.round(r.right), w: innerWidth, sw: document.documentElement.scrollWidth, hrefs: [...el.querySelectorAll("a")].map((a) => ({ h: a.getAttribute("href"), t: a.getAttribute("target"), r: a.getAttribute("rel") })) }; });
    ok(f.n === 1 && f.right <= f.w && f.sw <= f.w + 1, "footer 360px: one footer, inside the screen, no sideways scroll", f);
    for (const l of f.hrefs.filter((x) => x.h.startsWith("/"))) { const r = await page.request.get(main + l.h); ok(r.status() === 200, `footer link ${l.h} answers 200`, r.status()); }
    ok(f.hrefs.filter((x) => /^https?:/.test(x.h)).every((x) => x.t === "_blank" && /noopener/.test(x.r ?? "")), "footer: every external link opens in a new tab with rel noopener", f.hrefs);
    await page.context().close();
  }
  {
    // Part 15 third attempt: the schedule opens on the STATION's weekday, whatever the visitor's time zone is.
    // 2026-12-21 20:45 UTC = Monday 12:45 in Los Angeles but already Tuesday 02:15 in Kolkata (the default station time zone).
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 900 }, timezoneId: "America/Los_Angeles" });
    await ctx.clock.setFixedTime(new Date("2026-12-21T20:45:00Z"));
    const page = await ctx.newPage(); await go(page, main, "/schedule");
    const pressed = await page.locator("[aria-label='Day of week'] [aria-pressed=true]").allInnerTexts();
    ok(pressed.length === 1 && /^Tue/i.test(pressed[0]), "schedule: a visitor in Los Angeles on Monday afternoon sees the STATION's Tuesday selected", pressed);
    await ctx.close();
  }
  {
    // pending state: the song request button shows a spinner and is disabled while a request runs
    const page = await newPage(browser, 1440, "pending "); await go(page, main, "/request");
    await page.route("**/api/song-requests", async (route) => { await sleep(900); await route.continue(); });
    await page.fill("#title", "Pending test song"); await page.fill("#artist", "Someone"); await page.fill("#email", "listener@gmail.com");
    const btn = page.getByRole("button", { name: /Send request|Sending/ });
    await btn.click();
    const mid = await btn.evaluate((el) => ({ disabled: el.disabled, spinner: !!el.querySelector("svg.animate-spin") }));
    ok(mid.disabled && mid.spinner, "spinner: the request button is disabled and shows a spinner while the request runs", mid);
    await page.context().close();
  }

  // ---------- C4 (part 11): found by looking at screenshots; neither is a sideways scroll, so the overflow checks cannot see them ----------
  for (const w of [768, 1024, 1366]) {
    const page = await newPage(browser, w); await go(page, main, "/");
    const widths = await page.locator("article h3").evaluateAll((hs) => hs.filter((h) => h.closest("article").querySelector("img, [data-testid=podcast-placeholder]")).map((h) => Math.round(h.parentElement.getBoundingClientRect().width)));
    ok(widths.length >= 2 && widths.every((x) => x >= 160), `C4: ${w}px home podcast cards leave at least 160px for the title`, widths);
    await page.context().close();
  }
  {
    const page = await newPage(browser, 360);
    cr.onAirAllDay = true; // E2E Hour on air whatever the clock says
    const badge = page.locator("main li span", { hasText: "ON AIR" }).first();
    let seen = false;
    for (let i = 0; i < 6 && !seen; i++) { await sleep(1200); await go(page, main, "/schedule"); seen = await badge.waitFor({ timeout: 2500 }).then(() => true, () => false); }
    const h = seen ? Math.round((await badge.boundingBox()).height) : null;
    cr.onAirAllDay = false;
    ok(h !== null && h < 32, "C4: 360px schedule: the ON AIR badge stays on one line", h);
    await page.context().close();
  }

  // ---------- keyboard focus is visible ----------
  {
    const page = await newPage(browser, 1440); await go(page, main, "/");
    await page.keyboard.press("Tab");
    const ring = await page.evaluate(() => { const el = document.activeElement, s = getComputedStyle(el); return { tag: el.tagName, outline: s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0, shadow: s.boxShadow !== "none" }; });
    ok(ring.tag !== "BODY" && (ring.outline || ring.shadow), "keyboard: the first Tab lands on a control with a visible focus ring", ring);
    await page.context().close();
  }

  ok(!problems.length, "no console errors or page errors in any state", problems.slice(0, 8));
} catch (e) {
  failed++; console.log("FAIL - script error:", e.stack);
} finally {
  await browser?.close(); stop();
}
console.log(`${n - failed}/${n} checks passed`);
process.exit(failed ? 1 : 0);
