#!/usr/bin/env node
// Local backup player: loops a folder of audio files forever, with NO internet. The venue-watchdog starts it when the live stream is down.
// Usage: node scripts/ops/backup-player.mjs <folder> [--player "<command with {file}>"] [--shuffle] [--ext mp3,wav,flac,ogg,m4a,aac,opus]
//   --player  command line, split on whitespace (NO shell, no quoting). Every "{file}" is replaced by the file path.
//             Or set the CR_BACKUP_PLAYER environment variable (the watchdog's --backup option cannot carry a quoted value). Default: ffplay -nodisp -autoexit -loglevel error {file}      (needs ffplay on the receiver PC)
//   --shuffle play the files in a different random order on every pass (default: alphabetical)
//   --ext     comma list of extensions to play (default mp3,wav,flac,ogg,m4a,aac,opus). Anything else in the folder is ignored.
// The folder is re-read before every pass, so files can be added or removed while it runs. An empty or unreadable folder is retried
// every 5 s (logged once per change), never a crash. A file that fails in under 1 s is skipped and the rest keep playing; if every
// file in a pass fails quickly, the player waits 3 s before the next pass so a broken folder or sound device cannot spin the CPU.
// Signals: SIGTERM / SIGINT stop the current player (SIGTERM, SIGKILL after 3 s), log STOP, exit 0.
// Exit codes: 0 stopped by signal | 2 usage error (folder missing, bad option, player command not found).
// Not done: playing announcements (the Control Room does not feed this player), crossfades, volume control, a real sound device test.
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { resolveCommand } from "./venue-watchdog.mjs";

const ts = () => new Date().toISOString();
export function listAudio(dir, exts) {
  let names; try { names = fs.readdirSync(dir); } catch { return null; }
  return names.filter(n => exts.includes(path.extname(n).slice(1).toLowerCase())).sort()
    .map(n => path.join(dir, n)).filter(f => { try { const s = fs.statSync(f); return s.isFile() && s.size > 0; } catch { return false; } });
}

function main() {
  const a = process.argv.slice(2);
  const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  const valueFlags = new Set(["--player", "--ext"]);
  const positional = a.filter((x, i) => !x.startsWith("--") && !valueFlags.has(a[i - 1]));
  const usage = (m) => { console.error(`${m}\nusage: node scripts/ops/backup-player.mjs <folder> [--player "<command with {file}>"] [--shuffle] [--ext mp3,wav]`); process.exit(2); };
  if (positional.length !== 1) usage("exactly one folder is required");
  const dir = path.resolve(positional[0]);
  try { if (!fs.statSync(dir).isDirectory()) usage("not a folder: " + dir); } catch { usage("folder not found: " + dir); }
  const exts = (opt("ext", "mp3,wav,flac,ogg,m4a,aac,opus") || "").toLowerCase().split(",").map(s => s.trim().replace(/^\./, "")).filter(Boolean);
  if (!exts.length || exts.some(e => !/^[a-z0-9]{1,8}$/.test(e))) usage("--ext must be a comma list of extensions such as mp3,wav");
  const spec = (opt("player", process.env.CR_BACKUP_PLAYER || "ffplay -nodisp -autoexit -loglevel error {file}") || "").trim();
  const tokens = spec.split(/\s+/);
  if (!tokens.some(t => t.includes("{file}"))) usage("--player must contain {file}");
  const exe = resolveCommand(tokens[0]);
  if (!exe) usage(`player command not found: ${tokens[0]}`);
  const shuffle = a.includes("--shuffle");
  const log = (ev, d = "") => console.log(`${ts()} ${ev}${d ? " " + d : ""}`);

  let stopping = false, child = null, wake = null, lastEmpty = null;
  const sleep = (ms) => new Promise(r => { const t = setTimeout(() => { wake = null; r(); }, ms); wake = () => { clearTimeout(t); wake = null; r(); }; });
  const play = (file) => new Promise(resolve => {
    const argv = tokens.slice(1).map(t => t.split("{file}").join(file));
    const started = Date.now();
    child = spawn(exe, argv, { detached: true, stdio: ["ignore", "ignore", "ignore"] });
    child.once("error", () => { child = null; resolve({ code: null, ms: 0 }); });
    child.once("exit", (code, signal) => { child = null; resolve({ code: signal ? null : code, ms: Date.now() - started }); });
  });
  (async () => {
    log("START", `folder ${dir}, player ${path.basename(exe)}${shuffle ? ", shuffle" : ""}`);
    while (!stopping) {
      let files = listAudio(dir, exts);
      if (!files || !files.length) { const why = files ? "no audio files" : "folder not readable"; if (lastEmpty !== why) log("WAIT", `${why} in ${dir}; checking again every 5 s`); lastEmpty = why; await sleep(5000); continue; }
      lastEmpty = null;
      if (shuffle) for (let i = files.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [files[i], files[j]] = [files[j], files[i]]; }
      let anyLong = false;
      for (const f of files) {
        if (stopping) break;
        log("PLAY", path.basename(f));
        const r = await play(f);
        if (stopping) break;
        if (r.code !== 0 || r.ms < 1000) log("SKIP", `${path.basename(f)} ended after ${(r.ms / 1000).toFixed(1)}s${r.code === 0 ? "" : ` (code ${r.code})`}`);
        if (r.ms >= 1000 && r.code === 0) anyLong = true;
      }
      if (!anyLong && !stopping) await sleep(3000);
    }
  })();
  let shuttingDown = false;
  async function shutdown(sig) {
    if (shuttingDown) return; shuttingDown = true; stopping = true;
    log("STOP", `received ${sig}`); wake?.();
    const c = child;
    if (c?.pid) {
      const alive = () => { try { process.kill(c.pid, 0); return true; } catch { return false; } };
      try { process.kill(-c.pid, "SIGTERM"); } catch { /* gone */ }
      for (let i = 0; i < 30 && alive(); i++) await new Promise(r => setTimeout(r, 100));
      if (alive()) { try { process.kill(-c.pid, "SIGKILL"); } catch { /* gone */ } }
    }
    process.exit(0);
  }
  process.on("SIGTERM", () => shutdown("SIGTERM")); process.on("SIGINT", () => shutdown("SIGINT"));
}
if (process.argv[1]?.endsWith("backup-player.mjs")) main();
