// A2, A4, A5 in Chromium against the production build (run `npm run build` first). Fake AzuraCast on a local port.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http";
import { createRequire } from "node:module";
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_MODULE || "playwright");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-fix-")), PW = "Test-Password-123!";
const wav = path.join(tmp, "a.wav"); spawnSync("ffmpeg", ["-y", "-f", "lavfi", "-i", "sine=frequency=440:duration=20", wav]);
let missing = false, listen = null; // listen: what the fake station reports as its stream address (null = base + /radio)
const fake = http.createServer((q, r) => {
  if (q.url.startsWith("/api/nowplaying/")) return r.end(JSON.stringify({ is_online: true, station: { name: "T", listen_url: listen === null ? `${base}/radio` : listen }, now_playing: { song: { title: "Tone", artist: "T" } } }));
  if (missing) { r.statusCode = 404; return r.end(); }
  r.setHeader("content-type", "audio/wav"); r.end(fs.readFileSync(wav));
});
await new Promise((res) => fake.listen(0, "127.0.0.1", res));
const base = `http://127.0.0.1:${fake.address().port}`, port = 3187, url = `http://127.0.0.1:${port}`;
const env = { ...process.env, NODE_ENV: "production", DATA_DIR: tmp, DATABASE_URL: `file:${tmp}/cr.db`, SESSION_SECRET: "x".repeat(48), AZURACAST_BASE_URL: base, AZURACAST_STATION_ID: "s", SEED_DEMO_DATA: "false" };
const made = spawnSync("npm", ["run", "create-admin", "--", "--username", "boss", "--role", "admin"], { env, input: PW + "\n", encoding: "utf8" });
const app = spawn("node_modules/.bin/next", ["start", "-p", String(port), "-H", "127.0.0.1"], { env, detached: true, stdio: "ignore" });
let failed = 0; const ok = (c, m) => { console.log(`${c ? "PASS" : "FAIL"} ${m}`); if (!c) failed++; };
let browser;
try {
  ok(made.status === 0, "admin created");
  for (let i = 0; i < 100; i++) { try { if ((await fetch(`${url}/login`)).ok) break; } catch {} await new Promise((r) => setTimeout(r, 300)); }
  browser = await chromium.launch({ args: ["--autoplay-policy=no-user-gesture-required"] });
  const page = await browser.newPage({ viewport: { width: 1366, height: 800 } });
  page.setDefaultTimeout(8000);
  await page.goto(`${url}/login`, { waitUntil: "networkidle" });
  await page.fill("#username", "boss"); await page.fill("#password", PW); await page.press("#password", "Enter");
  await page.waitForURL(`${url}/`);
  await page.waitForLoadState("networkidle"); // the server-rendered button exists before React hydrates; a click then is lost
  const btn = page.getByRole("button", { name: "Monitor web stream" }); await btn.waitFor();
  ok(!/\b\d+\/\d+\b/.test(await page.locator("aside, nav").first().innerText()), "A5 no permission count in sidebar");
  // part 11: a click before the first /api/station answer must not claim that there is no stream
  let release; const held = new Promise((r) => { release = r; });
  await page.route("**/api/station", async (route) => { await held; await route.continue(); });
  await page.reload();
  await page.waitForFunction(() => [...document.querySelectorAll("button")].some((b) => b.textContent.includes("Monitor web stream") && Object.keys(b).some((k) => k.startsWith("__reactProps"))));
  await btn.click();
  ok(await page.getByText("Still loading the station").waitFor({ timeout: 3000 }).then(() => true, () => false), "A2 click while the station is loading says so");
  ok(!(await page.getByText("There is no stream to monitor").count()), "A2 click while loading does not claim there is no stream");
  release(); await page.unrouteAll({ behavior: "wait" });
  await page.getByText("Tone", { exact: true }).waitFor(); // station data has arrived
  await btn.click();
  ok(await page.getByRole("button", { name: "Stop monitoring" }).waitFor().then(() => true, () => false), "A2 stream plays");
  await page.getByRole("button", { name: "Stop monitoring" }).click();
  missing = true; await btn.click();
  ok(await page.getByText("Could not play the stream").waitFor().then(() => true, () => false), "A2 failure is explained");
  // A2 part 9: every failure gives a reason. Stream address on another origin than AZURACAST_BASE_URL -> the CSP blocks it and the message says so.
  const reload = async () => { await new Promise((r) => setTimeout(r, 4500)); /* server caches the station snapshot for 4 s */ await page.goto(`${url}/`, { waitUntil: "networkidle" }); };
  listen = "http://127.0.0.1:9/radio"; await reload(); await btn.click();
  ok(await page.getByText("The browser blocked this stream").waitFor().then(() => true, () => false), "A2 blocked origin is explained");
  ok(await page.getByRole("button", { name: "Monitor web stream" }).isEnabled(), "A2 button is usable again after a failure");
  listen = ""; await reload(); await btn.click();
  ok(await page.getByText("There is no stream to monitor").waitFor().then(() => true, () => false), "A2 no-stream message on click (button is not silently disabled)");
  ok(await btn.isEnabled(), "A2 button is not disabled without a stream");
  listen = null; missing = false; await reload();
  // slow stream: a visible connecting state
  await page.goto(`${url}/emergency`);
  ok(await page.getByText("No clip can be chosen yet").waitFor().then(() => true, () => false), "A4 empty list explained");
  ok(await page.locator('a[href="/library"]', { hasText: "Audio library" }).count() > 0, "A4 link to library");
} catch (e) { ok(false, e.message.split("\n")[0]); }
finally { await browser?.close(); try { process.kill(-app.pid); } catch {} fake.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
process.exit(failed ? 1 : 0);
