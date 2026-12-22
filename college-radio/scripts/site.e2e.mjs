// Browser + HTTP tests of the public website against MOCKS: AzuraCast (now-playing), Control Room (/content, song requests) and a local
// ffmpeg HLS stream (MP3 in MPEG-TS, because Playwright's Chromium has no AAC) plus an Icecast-like MP3 URL. Nothing here is real AzuraCast.
// Run: PLAYWRIGHT_MODULE=/opt/npm-tools/node_modules/playwright npm run test:site     (needs ffmpeg with libmp3lame on PATH; about 2-3 minutes, 130 s measured)
// It makes its OWN build in .next-e2e (NEXT_DIST_DIR) with fixed local ports baked into the NEXT_PUBLIC_* values. SITE_E2E_BASE changes the first port
// (default 5900), SITE_E2E_SKIP_BUILD=1 reuses an existing .next-e2e built with the same base. Proves, in order: now-playing cache, content source and
// banners, nonce CSP in a real browser, interactive pages, HLS playback / reconnect / fallback to Icecast.
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { randomBytes } from "node:crypto";
import http from "node:http";
import fs from "node:fs"; import os from "node:os"; import path from "node:path";

const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const ROOT = process.cwd();
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "site-e2e-"));
const sleep = ms => new Promise(r => setTimeout(r, ms));
let n = 0, failed = 0;
const ok = (c, m, info) => { n++; if (c) console.log("ok -", m); else { failed++; console.log("FAIL -", m, info === undefined ? "" : JSON.stringify(info)); } };
const kids = [], servers = [];
const stop = () => { kids.forEach(k => { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } }); servers.forEach(s => s.close()); };

// ---- fixed ports (baked into the build) ----
const B = Number(process.env.SITE_E2E_BASE || 5900);
const P = { media: B + 1, azMain: B + 2, crMain: B + 3, crContent: B + 4, azNp: B + 5, azDefault: B + 6, azSched: B + 7, siteMain: B + 10, siteNp: B + 11, siteDefault: B + 12, siteContent: B + 13, siteSample: B + 14, siteSched: B + 15 };
const local = p => `http://127.0.0.1:${p}`;
const READ_KEY = randomBytes(24).toString("hex"), REQ_KEY = randomBytes(24).toString("hex");

// ---- mock servers ----
function listen(port, handler) { return new Promise((res, rej) => { const s = http.createServer(handler); s.on("error", rej); s.listen(port, "127.0.0.1", () => { servers.push(s); res(s); }); }); }

/** Mock AzuraCast: GET /api/nowplaying/e2e. mode "ok" | "fail". Delays each answer by 300 ms so parallel callers really overlap. */
async function mockAzuraCast(port) {
  const st = { mode: "ok", count: 0 };
  await listen(port, (req, res) => {
    if (req.url !== "/api/nowplaying/e2e") { res.writeHead(404).end(); return; }
    st.count++;
    setTimeout(() => {
      if (st.mode === "fail") { res.writeHead(500, { "content-type": "text/plain" }).end("boom"); return; }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ is_online: true, live: { is_live: false },
        now_playing: { song: { title: "Mock Song", artist: "Mock Artist" } }, song_history: [{ played_at: 1, song: { title: "Earlier Song", artist: "Earlier Artist" } }] }));
    }, 300);
  });
  return st;
}

const content = () => ({
  generatedAt: new Date().toISOString(),
  rjs: [{ slug: "e2e-rj", name: "Ravi Tester", bio: "Mock RJ from the mock control room.", social: [{ label: "Mock RJ link", href: "https://example.org/rj" }] }],
  shows: [{ slug: "e2e-hour", title: "E2E Hour", description: "From the mock control room", rjSlug: "e2e-rj", category: "Talk", social: [{ label: "Mock show link", href: "https://example.org/show" }], slots: [{ day: 2, start: "10:00", end: "11:00" }] }],
  podcasts: [
    { slug: "e2e-ep1", title: "Mock episode one", description: "First mock episode", url: "https://example.org/a.mp3", showSlug: "e2e-hour", rjSlug: "e2e-rj", category: "Talk", publishedOn: "2026-11-20", durationSec: 600 },
    { slug: "e2e-ep2", title: "Mock episode two", description: "Second mock episode", url: "https://example.org/b.mp3", showSlug: "e2e-hour", rjSlug: "e2e-rj", category: "Sports", publishedOn: "2026-11-10", durationSec: 300 },
  ],
  schedule: [],
});
/** Mock Control Room: GET /api/website/content needs the READ key, POST /api/website/public/song-requests needs the REQUESTS key (the two are different on purpose). */
async function mockControlRoom(port) {
  const st = { mode: "ok", contentCalls: 0, wrongKey: 0, requests: [], requestAuthFailures: 0 };
  await listen(port, (req, res) => {
    const auth = req.headers.authorization || "";
    if (req.method === "GET" && req.url === "/api/website/content") {
      if (auth !== `Bearer ${READ_KEY}`) { st.wrongKey++; res.writeHead(401).end(); return; }
      st.contentCalls++;
      if (st.mode === "fail") { res.writeHead(503).end("down"); return; }
      res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(content())); return;
    }
    if (req.method === "POST" && req.url === "/api/website/public/song-requests") {
      if (auth !== `Bearer ${REQ_KEY}`) { st.requestAuthFailures++; res.writeHead(401).end(); return; }
      let b = ""; req.on("data", d => { b += d; }); req.on("end", () => { st.requests.push(JSON.parse(b || "{}")); res.writeHead(201, { "content-type": "application/json" }).end(JSON.stringify({ id: "mock-" + st.requests.length })); });
      return;
    }
    res.writeHead(404).end();
  });
  return st;
}

/** HLS (live playlist written by ffmpeg in real time) + an Icecast-like MP3 file. playlist503 makes only the .m3u8 fail. Records every path requested. */
async function mockMedia(port, dir) {
  const st = { playlist503: false, hits: [], icecast: 0, playlist: 0, segments: 0 };
  await listen(port, (req, res) => {
    const u = new URL(req.url, "http://x"); st.hits.push(u.pathname);
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "range", "access-control-expose-headers": "content-length,content-range" };
    if (req.method === "OPTIONS") { res.writeHead(204, cors).end(); return; }
    if (u.pathname === "/icecast.mp3") {
      st.icecast++;
      const file = path.join(dir, "ice.mp3"), size = fs.statSync(file).size; const m = /bytes=(\d+)-(\d*)/.exec(req.headers.range || "");
      if (m) { const a = Number(m[1]), z = m[2] ? Math.min(Number(m[2]), size - 1) : size - 1; res.writeHead(206, { ...cors, "content-type": "audio/mpeg", "content-range": `bytes ${a}-${z}/${size}`, "content-length": z - a + 1, "accept-ranges": "bytes" }); fs.createReadStream(file, { start: a, end: z }).pipe(res); }
      else { res.writeHead(200, { ...cors, "content-type": "audio/mpeg", "content-length": size, "accept-ranges": "bytes" }); fs.createReadStream(file).pipe(res); }
      return;
    }
    const m = /^\/hls\/([\w.-]+)$/.exec(u.pathname);
    if (m && fs.existsSync(path.join(dir, "hls", m[1]))) {
      const isList = m[1].endsWith(".m3u8");
      if (isList) { st.playlist++; if (st.playlist503) { res.writeHead(503, cors).end("down"); return; } } else st.segments++;
      res.writeHead(200, { ...cors, "content-type": isList ? "application/vnd.apple.mpegurl" : "video/mp2t", "cache-control": "no-store" }); fs.createReadStream(path.join(dir, "hls", m[1])).pipe(res); return;
    }
    res.writeHead(404, cors).end();
  });
  return st;
}

// ---- the website: one build, several runtime configurations ----
const siteLogs = {};
const cleanEnv = () => { const e = { ...process.env }; for (const k of Object.keys(e)) if (/^(CONTROL_ROOM|NOWPLAYING|CONTENT_|AZURACAST_|NEXT_PUBLIC_|DEMO_DATA_DIR|TRUST_PROXY|SCHEDULE_)/.test(k)) delete e[k]; return e; };
const baked = () => ({ NEXT_PUBLIC_RADIO_STREAM_URL: `${local(P.media)}/icecast.mp3`, NEXT_PUBLIC_RADIO_HLS_URL: `${local(P.media)}/hls/live.m3u8`, NEXT_PUBLIC_AZURACAST_BASE_URL: local(P.azMain),
  NEXT_PUBLIC_AZURACAST_STATION_ID: "e2e", NEXT_PUBLIC_SITE_URL: local(P.siteMain) });
async function serveSite(port, env) {
  const log = path.join(tmp, `site-${port}.log`), out = fs.openSync(log, "a");
  kids.push(spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(port), "-H", "127.0.0.1"], { cwd: ROOT, detached: true, stdio: ["ignore", out, out],
    env: { ...cleanEnv(), ...baked(), NODE_ENV: "production", NEXT_DIST_DIR: ".next-e2e", DEMO_DATA_DIR: path.join(tmp, "demo-" + port), ...env } }));
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${local(port)}/robots.txt`)).status === 200) { siteLogs[port] = () => fs.readFileSync(log, "utf8"); return; } } catch { /* not up */ } await sleep(300); }
  throw new Error(`site on ${port} did not start: ${fs.readFileSync(log, "utf8")}`);
}
const get = async (port, p, init) => { // one retry: a keep-alive socket the server closed while the test was sleeping
  for (let i = 0; ; i++) { try { const r = await fetch(`${local(port)}${p}`, { redirect: "manual", ...init }); return { status: r.status, headers: r.headers, body: await r.text() }; } catch (e) { if (i >= 1) throw e; } } };

// ---- browser helpers ----
async function newPage(browser, port) {
  const ctx = await browser.newContext();
  await ctx.addInitScript(() => { window.__csp = []; document.addEventListener("securitypolicyviolation", e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI || "inline"}`)); });
  const page = await ctx.newPage(); page.errors = [];
  page.on("console", m => { if (m.type() === "error") page.errors.push(`console: ${m.text()}`); });
  page.on("pageerror", e => page.errors.push(`pageerror: ${e.message}`));
  if (process.env.SITE_E2E_DEBUG) { page.on("request", r => console.log("  REQ", r.method(), r.url().slice(0, 110))); page.on("requestfinished", r => console.log("  FIN", r.url().slice(0, 110))); page.on("requestfailed", r => console.log("  FAILED", r.url().slice(0, 110))); }
  return page;
}
/** goto + a best-effort wait for the network to go quiet (the player polls now-playing, so "idle" is not guaranteed). */
const go = async (page, url) => { await page.goto(url, { waitUntil: "load" }); await page.waitForLoadState("networkidle", { timeout: 5000 }).catch(() => {}); };

/** Mock AzuraCast SCHEDULE (session 32; reply shape from the 0.23.7 source): GET /api/station/e2e/schedule?start=YYYY-MM-DD&end=YYYY-MM-DD, a plain array.
 *  One playlist rule (id 7) on 9 consecutive days, each 00:00-23:00 station time (IST), so something is always scheduled. mode "ok" | "fail". */
async function mockAzuraCastSchedule(port) {
  const st = { mode: "ok", count: 0, urls: [] };
  await listen(port, (req, res) => {
    if (!/^\/api\/station\/e2e\/schedule\?start=\d{4}-\d{2}-\d{2}&end=\d{4}-\d{2}-\d{2}$/.test(req.url)) { res.writeHead(404).end(); return; }
    st.count++; st.urls.push(req.url);
    if (st.mode === "fail") { res.writeHead(500).end("boom"); return; }
    const IST = 19800000, d0 = Math.floor((Date.now() + IST) / 86400000) * 86400000 - IST, iso = t => new Date(t + IST).toISOString().slice(0, 19) + "+05:30";
    const rows = Array.from({ length: 9 }, (_, i) => { const s = d0 + (i - 1) * 86400000, e = s + 23 * 3600000;
      return { id: 7, type: "playlist", name: "E2E Playlist", title: "E2E Playlist", description: "Playlist: E2E Playlist", start_timestamp: s / 1000, start: iso(s), end_timestamp: e / 1000, end: iso(e), is_now: i === 1 }; });
    res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify(rows));
  });
  return st;
}
/** The schedule source label that the home page's ON AIR / Up next block shows (rendered in the browser, not in the server HTML). */
async function homeSource(browser, port) {
  const page = await newPage(browser, port);
  try { await go(page, `${local(port)}/`); const el = await page.waitForSelector('[data-testid="onair-source"]', { timeout: 15000 }); return { source: await el.getAttribute("data-source"), text: (await el.textContent()) ?? "" }; }
  catch (e) { return { source: null, text: String(e.message).slice(0, 200) }; } finally { await page.context().close(); }
}
const schedLabel = body => { const m = body.match(/data-testid="schedule-source"[^>]*data-source="([a-z-]+)"[^>]*>([^<]*)</); return m ? { source: m[1], text: m[2] } : { source: null, text: "" }; };
const csp = page => page.evaluate(() => window.__csp);
const audioTime = page => page.evaluate(() => document.querySelector("audio").currentTime);
const status = page => page.evaluate(() => { const s = document.querySelector("[data-transport]"); return s ? { status: s.dataset.status, transport: s.dataset.transport } : null; });
async function waitFor(fn, ms, step = 250) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) return null; await sleep(step); } }

let browser;
try {
  if (!process.env.SITE_E2E_SKIP_BUILD) {
    console.log("building the website for the e2e run (own dist dir .next-e2e)...");
    const b = spawnSync(path.join(ROOT, "node_modules/.bin/next"), ["build"], { cwd: ROOT, encoding: "utf8", env: { ...cleanEnv(), ...baked(), NODE_ENV: "production", NEXT_DIST_DIR: ".next-e2e" } });
    ok(b.status === 0, "e2e build succeeded (no fonts mock needed)", (b.stdout + b.stderr).slice(-1500));
    if (b.status !== 0) throw new Error("build failed");
  }
  const media = await (async () => {
    fs.mkdirSync(path.join(tmp, "hls"), { recursive: true });
    const mk = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=330:sample_rate=44100:duration=900", "-c:a", "libmp3lame", "-b:a", "48k", "-ac", "1", path.join(tmp, "ice.mp3")], { encoding: "utf8" });
    ok(mk.status === 0, "ffmpeg made the Icecast-like MP3 (libmp3lame)", mk.stderr);
    const ff = spawn("ffmpeg", ["-v", "error", "-re", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-c:a", "libmp3lame", "-b:a", "64k", "-ac", "1", "-f", "hls", "-hls_time", "2", "-hls_list_size", "6",
      "-hls_flags", "delete_segments+independent_segments", "-hls_segment_type", "mpegts", "-hls_segment_filename", "seg%05d.ts", "live.m3u8"], { cwd: path.join(tmp, "hls"), detached: true, stdio: "ignore" });
    kids.push(ff);
    const ready = await waitFor(() => fs.existsSync(path.join(tmp, "hls/live.m3u8")) && (fs.readFileSync(path.join(tmp, "hls/live.m3u8"), "utf8").match(/\.ts/g) || []).length >= 3, 30_000);
    ok(!!ready, "ffmpeg is producing an HLS live playlist (MP3 in MPEG-TS)");
    return mockMedia(P.media, tmp);
  })();
  const azMain = await mockAzuraCast(P.azMain), crMain = await mockControlRoom(P.crMain);
  const azNp = await mockAzuraCast(P.azNp), azDef = await mockAzuraCast(P.azDefault), crC = await mockControlRoom(P.crContent);

  // ================= 1. now-playing cache (own instance: cache 2 s, stale 4 s) =================
  await serveSite(P.siteNp, { AZURACAST_INTERNAL_URL: local(P.azNp), NOWPLAYING_CACHE_SECONDS: "2", NOWPLAYING_STALE_SECONDS: "4" });
  await serveSite(P.siteDefault, { AZURACAST_INTERNAL_URL: local(P.azDefault) }); // defaults: 8 s cache, 30 s stale
  const defaultRun = (async () => { // runs in the background while the other sections go on; measured from the first good answer
    const first = await get(P.siteDefault, "/api/now-playing"); const t0 = Date.now(); azDef.mode = "fail";
    await sleep(Math.max(0, 10_000 - (Date.now() - t0))); const a = await get(P.siteDefault, "/api/now-playing");
    await sleep(Math.max(0, 36_000 - (Date.now() - t0))); const b = await get(P.siteDefault, "/api/now-playing");
    await sleep(Math.max(0, 39_800 - (Date.now() - t0))); const c = await get(P.siteDefault, "/api/now-playing");
    return { first, a, b, c };
  })();
  {
    const rs = await Promise.all(Array.from({ length: 20 }, () => get(P.siteNp, "/api/now-playing")));
    ok(rs.every(r => r.status === 200 && JSON.parse(r.body).current.title === "Mock Song"), "20 parallel requests all get the now-playing data");
    ok(azNp.count === 1, "20 parallel requests cause exactly 1 upstream AzuraCast call", azNp.count);
    await get(P.siteNp, "/api/now-playing"); await get(P.siteNp, "/api/now-playing");
    ok(azNp.count === 1, "further requests inside the cache period stay at 1 upstream call", azNp.count);
    await sleep(2300); const r = await get(P.siteNp, "/api/now-playing");
    ok(r.status === 200 && azNp.count === 2 && r.headers.get("x-nowplaying-stale") === "0", "a call after the TTL makes a new upstream call", { count: azNp.count });
    azNp.mode = "fail"; await sleep(2300);
    const s = await get(P.siteNp, "/api/now-playing");
    ok(s.status === 200 && s.headers.get("x-nowplaying-stale") === "1" && JSON.parse(s.body).current.title === "Mock Song", "upstream down: the last good answer is served, marked stale", [s.status, s.headers.get("x-nowplaying-stale")]);
    await sleep(4300); const dead = await get(P.siteNp, "/api/now-playing");
    ok(dead.status === 502 && JSON.parse(dead.body).error === "unreachable", "past the stale window the route answers 502", [dead.status, dead.body]);
  }
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  {
    const page = await newPage(browser, P.siteNp);
    await go(page, `${local(P.siteNp)}/listen`);
    const txt = await page.locator("main").innerText();
    ok(/Station status unavailable/.test(txt) && /not a live broadcast/.test(txt) && /Sample Track/.test(txt), "the UI says the station is unreachable and that the sample is not a live broadcast");
    azNp.mode = "ok"; await sleep(2300); const back = await get(P.siteNp, "/api/now-playing");
    ok(back.status === 200 && back.headers.get("x-nowplaying-stale") === "0", "the route recovers when AzuraCast is back");
    await page.context().close();
  }

  // ================= 2. content from the Control Room =================
  await serveSite(P.siteContent, { CONTROL_ROOM_API_URL: `${local(P.crContent)}/api/website`, CONTROL_ROOM_READ_KEY: READ_KEY, CONTROL_ROOM_API_KEY: REQ_KEY, CONTENT_CACHE_SECONDS: "3", CONTENT_STALE_SECONDS: "6", AZURACAST_INTERNAL_URL: local(P.azMain) });
  {
    const paths = ["/", "/schedule", "/rjs", "/podcasts", "/shows/e2e-hour", "/rjs/e2e-rj", "/podcasts/e2e-ep1", "/about"];
    const rs = await Promise.all([...paths, ...paths].map(p => get(P.siteContent, p)));
    ok(rs.every(r => r.status === 200), "pages built from Control Room data answer 200", rs.map(r => r.status));
    const show = rs[4].body, rj = rs[5].body, ep = rs[6].body;
    ok(show.includes("E2E Hour") && show.includes("From the mock control room") && /Wednesday, 10:00 AM to 11:00 AM/.test(show.replace(/<!-- -->/g, "")) && show.includes("Mock show link"), "the show page shows the Control Room's title, text, slot and social link");
    ok(rj.includes("Ravi Tester") && ep.includes("Mock episode one"), "the RJ and podcast pages show Control Room data");
    ok(rs[3].body.includes("Mock episode two") && rs[2].body.includes("Ravi Tester"), "list pages show Control Room data");
    ok(!rs[0].body.includes("data-content-source"), "fresh Control Room data shows no banner");
    { const l = schedLabel(rs[1].body), h = await homeSource(browser, P.siteContent);
      ok(l.source === "control-room" && /Control Room/.test(l.text), "schedule source label on /schedule: Control Room (AzuraCast schedule not available)", l);
      ok(h.source === "control-room" && /Control Room/.test(h.text), "schedule source label on the home page: Control Room", h); }
    ok(crC.contentCalls === 1, "16 page requests inside one cache period cause 1 Control Room call", crC.contentCalls);
    ok(crC.wrongKey === 0, "the website sent its READ key (never the requests key) to /content");
    await sleep(3200); await get(P.siteContent, "/");
    ok(crC.contentCalls === 2, "a request after the cache period makes a new Control Room call", crC.contentCalls);
    crC.mode = "fail"; await sleep(3200);
    const stale = await get(P.siteContent, "/"), page2 = await get(P.siteContent, "/shows/e2e-hour");
    ok(/data-content-source="stale"/.test(stale.body) && /last saved shows/.test(stale.body), "control room down: the stale banner appears");
    ok(page2.status === 200 && page2.body.includes("E2E Hour"), "control room down: the show page still serves the last data");
    await sleep(6600);
    const sample = await get(P.siteContent, "/"), gone = await get(P.siteContent, "/shows/e2e-hour"), sampleShow = await get(P.siteContent, "/shows/night-shift");
    ok(/data-content-source="sample"/.test(sample.body) && /control room can&#x27;t be reached|control room can't be reached/.test(sample.body), "past the stale window: the sample banner says the control room is unreachable");
    ok(gone.status === 404 && sampleShow.status === 200, "past the stale window: only sample pages exist (Control Room show 404, sample show 200)", [gone.status, sampleShow.status]);
    crC.mode = "ok"; await sleep(10_500);
    const back = await get(P.siteContent, "/shows/e2e-hour");
    ok(back.status === 200 && !back.body.includes("data-content-source"), "control room back: fresh data and no banner", back.status);
    const unk = await Promise.all(["/shows/nope", "/rjs/nope", "/podcasts/nope", "/shows/UPPER", "/shows/%00"].map(p => get(P.siteContent, p)));
    ok(unk.every(r => r.status === 404 && /Page not found/.test(r.body) && /html/.test(r.headers.get("content-type"))), "unknown slugs give a real 404 with the not-found page", unk.map(r => r.status));
    ok(!siteLogs[P.siteContent]().includes(READ_KEY) && !siteLogs[P.siteContent]().includes(REQ_KEY), "the website log never contains either key");
  }
  await serveSite(P.siteSample, { AZURACAST_INTERNAL_URL: local(P.azMain) });
  {
    const home = await get(P.siteSample, "/"), a = await get(P.siteSample, "/shows/night-shift"), b = await get(P.siteSample, "/shows/e2e-hour"), c = await get(P.siteSample, "/shows/nope"), d = await get(P.siteSample, "/rjs/rohan"), e = await get(P.siteSample, "/podcasts/e1");
    ok(/data-content-source="sample"/.test(home.body) && /no control room connected/.test(home.body), "unset Control Room: the sample banner says no control room is connected");
    ok(a.status === 200 && d.status === 200 && e.status === 200 && b.status === 404 && c.status === 404, "unset: sample ids 200, unknown ids 404", [a.status, d.status, e.status, b.status, c.status]);
    { const l = schedLabel((await get(P.siteSample, "/schedule")).body), h = await homeSource(browser, P.siteSample);
      ok(l.source === "sample" && /sample data/.test(l.text), "schedule source label on /schedule: built-in sample data", l);
      ok(h.source === "sample" && /sample data/.test(h.text), "schedule source label on the home page: built-in sample data", h); }
  }
  // ================= 2b. schedule from AzuraCast: fresh, stale, gone (session 32; mock follows the 0.23.7 reply shape) =================
  const azS = await mockAzuraCastSchedule(P.azSched);
  await serveSite(P.siteSched, { AZURACAST_INTERNAL_URL: local(P.azSched), SCHEDULE_CACHE_SECONDS: "5", SCHEDULE_STALE_SECONDS: "4" });
  {
    const t0 = Date.now();
    const r = await get(P.siteSched, "/schedule"), l = schedLabel(r.body), h = await homeSource(browser, P.siteSched);
    ok(l.source === "azuracast" && /station software \(AzuraCast\)\.$/.test(l.text), "schedule source label on /schedule: AzuraCast", l);
    ok(r.body.includes("E2E Playlist") && !r.body.includes("Playlist: E2E Playlist"), "the AzuraCast playlist name is listed; the generated 'Playlist: ...' text is not", r.status);
    ok(h.source === "azuracast" && /AzuraCast\)\./.test(h.text), "schedule source label on the home page: AzuraCast", h);
    ok(/^\/api\/station\/e2e\/schedule\?start=\d{4}-\d{2}-\d{2}&end=\d{4}-\d{2}-\d{2}$/.test(azS.urls[0] || ""), "the website asked AzuraCast for start and end dates", azS.urls[0]);
    ok(azS.count === 1, "/schedule and the home page inside one cache period cause 1 AzuraCast call", azS.count);
    azS.mode = "fail"; await sleep(Math.max(0, 5400 - (Date.now() - t0)));
    const r2 = await get(P.siteSched, "/schedule"), l2 = schedLabel(r2.body), h2 = await homeSource(browser, P.siteSched);
    ok(l2.source === "azuracast-stale" && /last known copy/.test(l2.text) && r2.body.includes("E2E Playlist"), "AzuraCast failing: /schedule shows the last copy and says it is stale", l2);
    ok(h2.source === "azuracast-stale" && /last known copy/.test(h2.text), "AzuraCast failing: the home page says stale", h2);
    await sleep(Math.max(0, 9800 - (Date.now() - t0)));
    const r3 = await get(P.siteSched, "/schedule"), l3 = schedLabel(r3.body), h3 = await homeSource(browser, P.siteSched);
    ok(l3.source === "sample" && h3.source === "sample", "past the stale window and no Control Room: both pages fall back to the sample label", [l3.source, h3.source]);
  }

  // ================= 3. CSP, in a real browser =================
  await serveSite(P.siteMain, { CONTROL_ROOM_API_URL: `${local(P.crMain)}/api/website`, CONTROL_ROOM_READ_KEY: READ_KEY, CONTROL_ROOM_API_KEY: REQ_KEY, CONTENT_CACHE_SECONDS: "3", AZURACAST_INTERNAL_URL: local(P.azMain), NOWPLAYING_CACHE_SECONDS: "2" });
  const SITE = local(P.siteMain);
  const nonceOf = h => /'nonce-([^']+)'/.exec(h || "")?.[1];
  {
    const a = await get(P.siteMain, "/"), b = await get(P.siteMain, "/");
    const ca = a.headers.get("content-security-policy") || "", cb = b.headers.get("content-security-policy") || "";
    const script = /(?:^|;\s*)script-src ([^;]*)/.exec(ca)?.[1] || "";
    ok(!!nonceOf(ca) && script.includes("'strict-dynamic'") && !script.includes("'unsafe-inline'") && !script.includes("'unsafe-eval'"), "CSP script-src has a nonce and 'strict-dynamic', no unsafe-inline, no unsafe-eval", script);
    ok(nonceOf(ca) !== nonceOf(cb), "the nonce is different on every request");
    ok(/style-src 'self' 'unsafe-inline'/.test(ca) && /frame-ancestors 'none'/.test(ca) && /object-src 'none'/.test(ca), "style-src keeps unsafe-inline (decision), framing and plugins refused");
    for (const p of ["/", "/listen", "/schedule", "/rjs", "/podcasts", "/request", "/about", "/shows/e2e-hour", "/shows/nope"]) {
      const r = await get(P.siteMain, p), nonce = nonceOf(r.headers.get("content-security-policy"));
      const tags = [...r.body.matchAll(/<script\b([^>]*)>/g)].map(m => m[1]);
      const inline = tags.filter(t => !/\bsrc=/.test(t));
      ok(nonce && inline.length > 0 && tags.every(t => t.includes(`nonce="${nonce}"`)), `every script tag on ${p} carries this request's nonce (${tags.length} tags, ${inline.length} inline)`, tags.filter(t => !t.includes(`nonce="${nonce}"`)).slice(0, 3));
      ok(!/\son(click|error|load)=/i.test(r.body), `no inline event handlers on ${p}`);
    }
    const api = await get(P.siteMain, "/api/now-playing");
    ok(!/unsafe-inline/.test(api.headers.get("content-security-policy") || "x") || api.headers.get("content-security-policy") === null || /default-src 'none'/.test(api.headers.get("content-security-policy")), "API responses carry the fixed locked-down CSP (or none), never the page CSP");
  }
  {
    const page = await newPage(browser, P.siteMain);
    for (const p of ["/", "/listen", "/schedule", "/rjs", "/podcasts", "/request", "/about"]) {
      await go(page, `${SITE}${p}`); await sleep(400);
      const v = await csp(page);
      ok(v.length === 0 && page.errors.length === 0, `no securitypolicyviolation events and no console errors on ${p}`, { v, errors: page.errors.slice(0, 3) });
      page.errors.length = 0;
    }
    // interactive behaviour under the strict CSP
    await go(page, `${SITE}/schedule`);
    await page.getByRole("button", { name: "Wednesday" }).click();
    ok((await page.getByRole("button", { name: "Wednesday" }).getAttribute("aria-pressed")) === "true" && await page.getByText("E2E Hour").first().isVisible() && await page.getByText("10:00 AM to 11:00 AM").isVisible(), "schedule tabs work: Wednesday shows the Control Room slot");
    await page.getByRole("button", { name: "Thursday" }).click();
    ok(await page.getByText("No scheduled shows on Thursday").isVisible(), "schedule tabs work: an empty day says so");
    await go(page, `${SITE}/podcasts`);
    ok(/2 episodes/.test(await page.getByRole("status").innerText()), "podcast archive lists both Control Room episodes");
    await page.getByRole("button", { name: "Sports" }).click();
    ok(/1 episode\b/.test(await page.getByRole("status").innerText()) && await page.getByText("Mock episode two").first().isVisible() && !(await page.getByText("Mock episode one").count()), "podcast filter works under CSP");
    await page.getByRole("button", { name: "All" }).click(); await page.fill("#q", "one");
    ok(/1 episode\b/.test(await page.getByRole("status").innerText()), "podcast search works under CSP");
    await go(page, `${SITE}/request`);
    await page.fill("#title", ""); await page.getByRole("button", { name: "Send request" }).click();
    ok(await page.locator("#title-err").isVisible(), "song-request form validation works under CSP");
    await page.fill("#name", "Asha"); await page.fill("#title", "Mock Anthem"); await page.fill("#artist", "The Mocks"); await page.fill("#email", "asha.listener@gmail.com");
    await page.getByRole("button", { name: "Send request" }).click(); await page.getByText("Request received.").waitFor({ timeout: 10_000 });
    ok(crMain.requests.length === 1 && crMain.requests[0].title === "Mock Anthem" && crMain.requestAuthFailures === 0, "the form posts to the Control Room with the requests key", crMain.requests);
    ok((await csp(page)).length === 0 && page.errors.length === 0, "no violations or console errors during the interactive checks", { errors: page.errors.slice(0, 3) });
    await page.context().close();

    // injected markup: a parser-inserted inline script and an inline handler without the nonce must NOT run; one with the right nonce is the control
    const inj = await newPage(browser, P.siteMain);
    await inj.route("**/about", async route => {
      const r = await route.fetch(); const nonce = nonceOf(r.headers()["content-security-policy"]);
      const body = (await r.text()).replace("</body>", `<script>window.__pwned=1</script><img src="/icon.svg" onload="window.__pwned2=1"><script nonce="${nonce}">window.__control=1</script></body>`);
      await route.fulfill({ response: r, body });
    });
    await go(inj, `${SITE}/about`); await sleep(300);
    const res = await inj.evaluate(() => ({ pwned: window.__pwned, pwned2: window.__pwned2, control: window.__control, v: window.__csp }));
    ok(res.pwned === undefined && res.pwned2 === undefined, "an injected inline script and an injected inline handler are blocked", res);
    ok(res.control === 1, "control: a script with the real nonce does run (the check can tell the difference)", res);
    ok(res.v.length >= 1 && res.v.some(x => x.startsWith("script-src")), "the browser reported the blocked injection as a CSP violation", res.v);
    await inj.context().close();
  }

  // ================= 4. HLS in a real browser =================
  const listen = async () => { const page = await newPage(browser, P.siteMain); await go(page, `${SITE}/listen`); return page; };
  {
    const page = await listen(); media.icecast = 0; media.playlist = 0; media.segments = 0; media.hits.length = 0;
    await page.getByRole("button", { name: "Listen live" }).first().click();
    const up = await waitFor(async () => { const s = await status(page); return s?.status === "playing" && s?.transport === "hls" ? s : null; }, 40_000);
    ok(!!up, "HLS: the player reaches playing with data-transport=hls (hls.js, MP3 in MPEG-TS)", await status(page));
    const t1 = await audioTime(page); await sleep(3500); const t2 = await audioTime(page);
    ok(t2 > t1 + 2, "HLS: currentTime advances", { t1, t2 });
    ok(media.playlist > 0 && media.segments > 0 && media.icecast === 0, "HLS: playlist and segments were requested, the Icecast URL was not", { playlist: media.playlist, segments: media.segments, icecast: media.icecast });
    ok((await csp(page)).length === 0, "HLS: no CSP violation while playing (blob: media, worker, cross-origin playlist)", await csp(page));

    // outage shorter than the retry budget: it must reconnect and stay on HLS
    media.playlist503 = true; await sleep(5000); media.playlist503 = false;
    const t3 = await audioTime(page);
    const again = await waitFor(async () => { const s = await status(page); return s?.status === "playing" && s?.transport === "hls" && (await audioTime(page)) > t3 + 2 ? s : null; }, 60_000);
    ok(!!again && media.icecast === 0, "HLS: after a short playlist 503 outage the player reconnects and keeps playing over HLS", { s: await status(page), icecast: media.icecast });
    await page.context().close();
  }
  {
    const page = await listen(); media.icecast = 0; media.playlist503 = false;
    await page.getByRole("button", { name: "Listen live" }).first().click();
    await waitFor(async () => (await status(page))?.status === "playing", 40_000);
    media.playlist503 = true;
    const fell = await waitFor(async () => { const s = await status(page); return s?.transport === "icecast" ? s : null; }, 150_000, 500);
    ok(!!fell, "HLS: with the playlist permanently 503 the player falls back to Icecast (data-transport=icecast)", await status(page));
    const playing = await waitFor(async () => (await status(page))?.status === "playing", 30_000);
    const t1 = await audioTime(page); await sleep(2500); const t2 = await audioTime(page);
    ok(!!playing && t2 > t1 + 1.5 && media.icecast > 0, "HLS fallback: the Icecast URL plays and its time advances", { icecast: media.icecast, t1, t2 });
    media.playlist503 = false; await page.context().close();
  }

  // ================= background check of the DEFAULT now-playing windows =================
  const d = await defaultRun;
  ok(d.first.status === 200 && d.a.status === 200 && d.a.headers.get("x-nowplaying-stale") === "1", "default settings: 10 s after the last good answer (upstream down) the stale answer is served", [d.a.status, d.a.headers.get("x-nowplaying-stale")]);
  ok(d.b.status === 200 && d.b.headers.get("x-nowplaying-stale") === "1", "default settings: still served stale 36 s after the last good answer (8 s cache + up to 30 s stale)", d.b.status);
  ok(d.c.status === 502, "default settings: at 39.8 s (more than 8 s + 30 s) the route answers 502", d.c.status);
} catch (e) { failed++; console.error(e); if (process.env.SITE_E2E_DEBUG) for (const [k, f] of Object.entries(siteLogs)) console.error(`--- site ${k} log ---\n${f().slice(-1500)}`); }
finally { await browser?.close(); stop(); await sleep(300); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(failed ? `${failed} of ${n} checks FAILED` : `all ${n} site e2e checks passed`);
process.exit(failed ? 1 : 0);
