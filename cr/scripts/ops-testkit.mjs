// Shared helpers for the ops script tests (monitor, watchdog): a throwaway local Icecast, ffmpeg sources, a tiny webhook receiver.
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const has = (b) => spawnSync("sh", ["-c", `command -v ${b}`]).status === 0;
let fails = 0, passes = 0;
export function check(name, ok, extra = "") { if (ok) { passes++; console.log(`  ok   ${name}`); } else { fails++; console.log(`  FAIL ${name}${extra ? "  -> " + extra : ""}`); } }
export const summary = (label) => { console.log(`\n${label}: ${passes} passed, ${fails} failed`); return fails === 0; };

/** Starts Icecast 2.x on a random high port in a temp dir. Returns {port, dir, base, stop, restart}. */
export async function startIcecast(port = 18000 + Math.floor(Math.random() * 1500)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "cr-ice-"));
  fs.writeFileSync(path.join(dir, "ice.xml"), `<icecast><limits><sources>8</sources><clients>50</clients></limits><authentication><source-password>testpw</source-password><admin-password>x</admin-password></authentication>
<hostname>localhost</hostname><security><chroot>0</chroot><changeowner><user>nobody</user><group>nogroup</group></changeowner></security><listen-socket><port>${port}</port><bind-address>127.0.0.1</bind-address></listen-socket>
<paths><basedir>/usr/share/icecast2</basedir><logdir>${dir}</logdir><webroot>/usr/share/icecast2/web</webroot><adminroot>/usr/share/icecast2/admin</adminroot></paths><logging><errorlog>error.log</errorlog></logging></icecast>`);
  fs.chmodSync(dir, 0o777); // icecast drops to user nobody when started as root
  let proc;
  const start = async () => {
    proc = spawn("icecast2", ["-c", path.join(dir, "ice.xml")], { stdio: "ignore" });
    for (let i = 0; i < 50; i++) { try { const r = await fetch(`http://127.0.0.1:${port}/status-json.xsl`); await r.body?.cancel(); if (r.ok) return; } catch { /* not up yet */ } await sleep(100); }
    throw new Error("icecast did not start");
  };
  await start();
  return { port, dir, base: `http://127.0.0.1:${port}`,
    stop: async () => { proc?.kill("SIGKILL"); await sleep(300); },
    restart: async () => { proc?.kill("SIGKILL"); await sleep(500); await start(); },
    cleanup: async () => { proc?.kill("SIGKILL"); await sleep(200); fs.rmSync(dir, { recursive: true, force: true }); } };
}

/** ffmpeg source feeding a mount. kind: tone | silent | tone-gap(startSec,endSec silence) ; returns {proc, stop}. */
export function startSource(ice, mount, kind = "tone", gap = [5, 11]) {
  const input = kind === "silent" ? "anullsrc=r=44100:cl=stereo"
    : kind === "tone-gap" ? `sine=frequency=440:sample_rate=44100,volume=0:enable='between(t,${gap[0]},${gap[1]})'`
    : "sine=frequency=440:sample_rate=44100";
  const proc = spawn("ffmpeg", ["-loglevel", "error", "-re", "-f", "lavfi", "-i", input, "-ac", "2", "-c:a", "libmp3lame", "-b:a", "64k", "-f", "mp3", "-content_type", "audio/mpeg", `icecast://source:testpw@127.0.0.1:${ice.port}${mount}`], { stdio: "ignore" });
  return { proc, stop: async () => { proc.kill("SIGKILL"); await sleep(400); } };
}

/** Waits until GET mount answers 200 and delivers data. */
export async function waitMount(ice, mount, ms = 10000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    try { const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 2000); const r = await fetch(ice.base + mount, { signal: ac.signal }); const ok = r.status === 200; await r.body?.cancel().catch(() => {}); clearTimeout(t); if (ok) return true; } catch { /* retry */ }
    await sleep(200);
  }
  return false;
}

/** Local webhook receiver. status = HTTP status it answers (changeable). hits = parsed JSON bodies. */
export async function startHook(status = 200) {
  const hits = []; const state = { status };
  const server = http.createServer((req, res) => { let b = ""; req.on("data", (d) => (b += d)); req.on("end", () => { try { hits.push(JSON.parse(b)); } catch { hits.push({ raw: b }); } res.statusCode = state.status; res.end("ok"); }); });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}/hook`, hits, state, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

export function run(cmd, args, opts = {}) {
  return new Promise((resolve) => {
    const p = spawn(cmd, args, { ...opts, stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = "";
    p.stdout.on("data", (d) => (out += d)); p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
  });
}
