#!/usr/bin/env node
// Local load-test rig. Starts: an ffmpeg HLS live stream (MP3 in MPEG-TS, written in real time), a MOCK AzuraCast now-playing answer (50 ms),
// the REAL built website (next start, own build in .next-load) and nginx from the system package in front of both (/hls/ = static files,
// everything else = the website). Then runs scripts/loadtest.mjs against nginx for each listener count given.
// Everything is local mock: NOT AzuraCast, NOT a CDN, not the Docker proxy. Needs: ffmpeg with libmp3lame, nginx on PATH, a free port range.
// usage: node scripts/loadtest-local.mjs [--extra "--now-playing none"] [--steps 25,250] [--duration 30] [--base-port 6100] [--skip-build]
import { spawn, spawnSync } from "node:child_process"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import http from "node:http"; import { fileURLToPath } from "node:url";
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf("--" + k); return i >= 0 ? a[i + 1] : d; };
const steps = String(opt("steps", "25,250")).split(",").map(Number), duration = Number(opt("duration", 30)), P = Number(opt("base-port", 6100));
const extra = opt("extra", "").split(" ").filter(Boolean); // e.g. --extra "--now-playing none" (passed to loadtest.mjs)
const NGX = P, WEB = P + 1, MOCK = P + 2;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-load-")); fs.mkdirSync(path.join(tmp, "hls")); fs.chmodSync(tmp, 0o755); fs.chmodSync(path.join(tmp, "hls"), 0o755); // nginx workers run as another user and must read the segments
const kids = []; const stopAll = () => { for (const k of kids) { try { process.kill(-k.pid, "SIGKILL"); } catch { /* gone */ } } };
process.on("exit", stopAll); process.on("SIGINT", () => process.exit(130));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { PATH: process.env.PATH, HOME: process.env.HOME, NODE_ENV: "production", NEXT_DIST_DIR: ".next-load",
  NEXT_PUBLIC_RADIO_STREAM_URL: `http://127.0.0.1:${NGX}/icecast.mp3`, NEXT_PUBLIC_RADIO_HLS_URL: `http://127.0.0.1:${NGX}/hls/live.m3u8`, NEXT_PUBLIC_AZURACAST_BASE_URL: `http://127.0.0.1:${MOCK}`,
  NEXT_PUBLIC_AZURACAST_STATION_ID: "e2e", NEXT_PUBLIC_SITE_URL: `http://127.0.0.1:${NGX}`, TRUST_PROXY: "false" };
for (const c of ["ffmpeg", "nginx"]) if (spawnSync(c, ["-version"], { encoding: "utf8" }).error && spawnSync(c, ["-v"], { encoding: "utf8" }).error) { console.error(`${c} is required on the PATH`); process.exit(2); }

if (!a.includes("--skip-build")) {
  console.log("building the website into .next-load ...");
  const b = spawnSync(path.join(ROOT, "node_modules/.bin/next"), ["build"], { cwd: ROOT, encoding: "utf8", env });
  if (b.status !== 0) { console.error(b.stdout.slice(-1500), b.stderr.slice(-1500)); process.exit(1); }
}
let mockCalls = 0;
http.createServer((req, res) => { if (req.url !== "/api/nowplaying/e2e") { res.writeHead(404).end(); return; } mockCalls++;
  setTimeout(() => res.writeHead(200, { "content-type": "application/json" }).end(JSON.stringify({ is_online: true, live: { is_live: false }, now_playing: { song: { title: "Mock Song", artist: "Mock Artist" } }, song_history: [] })), 50);
}).listen(MOCK, "127.0.0.1");
kids.push(spawn("ffmpeg", ["-v", "error", "-re", "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=44100", "-c:a", "libmp3lame", "-b:a", "128k", "-ac", "2", "-f", "hls", "-hls_time", "4", "-hls_list_size", "6",
  "-hls_flags", "delete_segments+independent_segments", "-hls_segment_type", "mpegts", "-hls_segment_filename", "seg%05d.ts", "live.m3u8"], { cwd: path.join(tmp, "hls"), detached: true, stdio: "ignore" }));
const web = spawn(path.join(ROOT, "node_modules/.bin/next"), ["start", "-p", String(WEB), "-H", "127.0.0.1"], { cwd: ROOT, env: { ...env, NOWPLAYING_CACHE_SECONDS: "8" }, detached: true, stdio: "ignore" }); kids.push(web);
fs.writeFileSync(path.join(tmp, "nginx.conf"), `worker_processes auto; daemon off; pid ${tmp}/nginx.pid; error_log ${tmp}/error.log warn;
events { worker_connections 8192; }
http { include /etc/nginx/mime.types; access_log off; sendfile on; keepalive_timeout 30;
  client_body_temp_path ${tmp}/c; proxy_temp_path ${tmp}/p; fastcgi_temp_path ${tmp}/f; uwsgi_temp_path ${tmp}/u; scgi_temp_path ${tmp}/s;
  server { listen 127.0.0.1:${NGX};
    location /hls/ { alias ${tmp}/hls/; add_header Cache-Control "no-cache"; }
    location / { proxy_pass http://127.0.0.1:${WEB}; proxy_set_header Host $host; proxy_http_version 1.1; proxy_set_header Connection ""; } } }\n`);
kids.push(spawn("nginx", ["-c", path.join(tmp, "nginx.conf")], { detached: true, stdio: "ignore" }));
const up = async (url, ok = (r) => r.status === 200, ms = 40000) => { const t = Date.now(); while (Date.now() - t < ms) { try { if (ok(await fetch(url))) return true; } catch { /* not yet */ } await sleep(300); } return false; };
if (!(await up(`http://127.0.0.1:${NGX}/hls/live.m3u8`, (r) => r.status === 200 && true))) { console.error("HLS playlist never appeared via nginx"); process.exit(1); }
await sleep(9000); // let ffmpeg write a few segments
if (!(await up(`http://127.0.0.1:${NGX}/api/now-playing`))) { console.error("website now-playing never answered 200 via nginx (mock AzuraCast)"); process.exit(1); }
const v = spawnSync("nginx", ["-v"], { encoding: "utf8" }); console.log(`rig up: ${(v.stderr || v.stdout).trim()}, ffmpeg HLS (128 kbit/s MP3-in-TS, 4 s segments), website on :${WEB}, mock AzuraCast on :${MOCK}`);
let worst = 0;
for (const n of steps) {
  mockCalls = 0; console.log(`\n=== ${n} simulated listeners for ${duration}s ===`);
  // Async on purpose: the mock AzuraCast lives in THIS process and must keep answering while the load runs (spawnSync would block it).
  const code = await new Promise((res) => spawn("node", [path.join(ROOT, "scripts/loadtest.mjs"), "--base", `http://127.0.0.1:${NGX}`, "--listeners", String(n), "--duration", String(duration), "--ramp", String(Math.min(10, Math.ceil(n / 25))), ...extra], { stdio: "inherit" }).on("exit", (c) => res(c ?? 1)));
  console.log(`mock AzuraCast was asked ${mockCalls} time(s) during this step (website caches now-playing; expect about ${Math.ceil(duration / 8)})`);
  worst = Math.max(worst, code);
}
console.log("\nreminder: local mock rig only; not AzuraCast, not a CDN, not the Docker proxy service.");
process.exit(worst);
