#!/usr/bin/env node
// Venue receiver watchdog: keeps a player (the thing that feeds the venue PA) connected to the station stream.
// Long-running supervisor, for systemd / a service manager. It does NOT decode or judge the audio (that is stream-monitor.mjs).
// Usage: node scripts/ops/venue-watchdog.mjs <stream-url> --player "<command with {url}>" [--alert-after 30] [--stable 20]
//          [--max-backoff 30] [--webhook <url>]
//   --player        command line, split on whitespace (NO shell, no quoting). Every "{url}" is replaced by the stream URL.
//                   Example: --player "ffplay -nodisp -autoexit -loglevel error -rw_timeout 10000000 {url}"
//   --alert-after   seconds of downtime before ONE "DOWN" alert (default 30). Downtime runs from the drop until the player has been
//                   stable for --stable seconds, so a player that restarts and dies again and again still alerts. A drop that is
//                   back and stable sooner than --alert-after sends nothing.
//   --stable        seconds the player must keep running before the stream counts as recovered (default 20, or half of
//                   --alert-after if that is smaller; must be shorter than --alert-after). Sends ONE "RECOVERED" if a DOWN alert
//                   was sent. A player that ran at least this long also resets the reconnect back-off.
//   --max-backoff   longest wait between reconnect attempts in seconds (default 30). Waits go 1, 2, 4 ... up to this.
// Session 31 additions (all optional; without them the behaviour is exactly as before, plus hang detection, see --hang-after):
//   --hang-after S      a player that is RUNNING but shows no activity for S seconds is HUNG: it is killed (SIGKILL to its process group) and handled
//                       like an exit (default 30; 0 = off). Activity = context switches of all its threads + CPU time, read from /proc/<pid> (Linux).
//                       A frozen (SIGSTOP), deadlocked or never-working player is caught; a player stuck in a busy loop, or one with its own
//                       timers that keep waking it, looks alive and is NOT caught. A player only counts as "running well" (and a drop only
//                       as recovered) after it has shown real activity.
//   --silence-after S   sample the stream (ffmpeg silencedetect, -50 dB) and treat S seconds of silence as DOWN even though the player runs
//                       (default 20; 0 = off). Checked while the player runs and while the backup runs.
//   --backup "<cmd>"    local backup player command (no {url}), for example: node scripts/ops/backup-player.mjs /srv/backup-music
//   --backup-after N    seconds of downtime (player dead, hung, or stream silent/unavailable) before the backup is started (default 60).
//                       The main player is stopped at that moment, so the two never play together.
//   --return-after M    seconds the STREAM must have been healthy (reachable and not silent) before the backup is stopped and the main
//                       player is started again (default 30).
// Loop: probe the URL (HTTP 200, audio content type, first bytes) -> start the player -> when the player exits, log DROP,
//   wait (back-off), probe again, restart. If the probe fails the player is not started and the wait grows.
// Webhook: POSTs JSON {status: "DOWN"|"RECOVERED", text, url, detail, down_since, downtime_seconds, checked_at, host}.
//   The URL may come from the CR_WATCHDOG_WEBHOOK environment variable instead (keeps a token out of `ps`).
//   A failed webhook is reported on stderr and never stops the watchdog.
// Signals: SIGTERM / SIGINT stop the player (SIGTERM, then SIGKILL after 3 s), log STOP and exit 0.
// Exit codes: 0 stopped by signal | 1 internal error (loop crashed) | 2 usage error (bad option, player command not found).
// KNOWN LIMITS (also in the docs): hang detection needs Linux /proc and counts only the player's own process (not its children); a player that is busy but outputs nothing is not caught; a player that is busy but outputs nothing (a wrong sound device, a muted mixer) is not detected: only silence IN THE STREAM is. Credentials in the URL are masked in logs and alerts, but the player gets
//   the real URL, so they are visible in `ps` on that machine. If the watchdog itself is SIGKILLed the player is left running.
// Needs: Node 22+. Nothing is installed or stored. Imports probeHttp / sendWebhook from stream-monitor.mjs.
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { probeHttp, sendWebhook, detectSilence } from "./stream-monitor.mjs";

const maskUrl = (u) => String(u).replace(/\/\/[^@/]*@/, "//***@");
const originOnly = (u) => { try { return new URL(u).origin; } catch { return "(invalid url)"; } };
const ts = () => new Date().toISOString();

/** Finds an executable like a shell would (absolute/relative path, or each PATH entry). Returns the path or null. */
export function resolveCommand(cmd) {
  const ok = (p) => { try { fs.accessSync(p, fs.constants.X_OK); return fs.statSync(p).isFile(); } catch { return false; } };
  if (cmd.includes("/")) return ok(cmd) ? cmd : null;
  for (const dir of (process.env.PATH || "").split(path.delimiter)) { if (dir && ok(path.join(dir, cmd))) return path.join(dir, cmd); }
  return null;
}

function main() {
  const a = process.argv.slice(2);
  const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  const valueFlags = new Set(["--player", "--alert-after", "--stable", "--max-backoff", "--webhook", "--hang-after", "--silence-after", "--backup", "--backup-after", "--return-after"]);
  const positional = a.filter((x, i) => !x.startsWith("--") && !valueFlags.has(a[i - 1]));
  const usage = (m) => { console.error(`${m}\nusage: node scripts/ops/venue-watchdog.mjs <stream-url> --player "<command with {url}>" [--alert-after 30] [--stable 20] [--max-backoff 30] [--webhook URL] [--hang-after 30] [--silence-after 20] [--backup "<cmd>" [--backup-after 60] [--return-after 30]]`); process.exit(2); };

  const url = positional[0];
  if (!url || positional.length > 1) usage("exactly one stream URL is required");
  if (!/^https?:\/\//i.test(url)) usage("the stream URL must start with http:// or https://");
  const playerSpec = (opt("player", "") || "").trim();
  if (!playerSpec) usage("--player is required");
  const tokens = playerSpec.split(/\s+/);
  if (!tokens.some((t) => t.includes("{url}"))) usage("--player must contain {url}");
  const alertAfter = Number(opt("alert-after", "30")), maxBackoff = Number(opt("max-backoff", "30"));
  if (!(alertAfter >= 1 && alertAfter <= 86400)) usage("--alert-after must be between 1 and 86400");
  const stable = Number(opt("stable", String(Math.min(20, alertAfter / 2)))); // default: 20 s, or half of --alert-after if that is smaller
  if (!(stable >= 0.5 && stable <= 3600)) usage("--stable must be between 0.5 and 3600");
  if (stable >= alertAfter) usage("--stable must be shorter than --alert-after (downtime lasts until the player has been stable, so otherwise every drop would alert)");
  if (!(maxBackoff >= 1 && maxBackoff <= 600)) usage("--max-backoff must be between 1 and 600");
  const hook = (opt("webhook", "") || process.env.CR_WATCHDOG_WEBHOOK || "").trim();
  if (hook && !/^https?:\/\//i.test(hook)) usage("the webhook must be an http(s) URL");
  const hangAfter = Number(opt("hang-after", "30")), silenceAfter = Number(opt("silence-after", "20"));
  if (!(hangAfter === 0 || (hangAfter >= 3 && hangAfter <= 3600))) usage("--hang-after must be 0 (off) or between 3 and 3600");
  if (!(silenceAfter === 0 || (silenceAfter >= 2 && silenceAfter <= 600))) usage("--silence-after must be 0 (off) or between 2 and 600");
  const backupSpec = (opt("backup", "") || "").trim();
  const backupAfter = Number(opt("backup-after", "60")), returnAfter = Number(opt("return-after", "30"));
  if (!(backupAfter >= 1 && backupAfter <= 86400)) usage("--backup-after must be between 1 and 86400");
  if (!(returnAfter >= 1 && returnAfter <= 86400)) usage("--return-after must be between 1 and 86400");
  const btokens = backupSpec ? backupSpec.split(/\s+/) : [];
  if (backupSpec && btokens.some((t) => t.includes("{url}"))) usage("--backup must not contain {url}: the backup plays local files and needs no internet");
  const bexe = backupSpec ? resolveCommand(btokens[0]) : null;
  if (backupSpec && !bexe) usage(`backup command not found: ${btokens[0]}`);
  const exe = resolveCommand(tokens[0]);
  if (!exe) usage(`player command not found: ${tokens[0]}`);
  const argv = tokens.slice(1).map((t) => t.split("{url}").join(url));

  const shown = maskUrl(url);
  const log = (event, detail = "") => console.log(`${ts()} ${event} ${shown}${detail ? ": " + detail : ""}`);

  let stopping = false, child = null, runningSince = null, downSince = null, alerted = false;
  let wake = null, hookChain = Promise.resolve();
  let mode = "live", backupChild = null, silentNow = false, healthySince = null, progressed = false, lastRchar = null, baseRchar = 0, backupGraceUntil = 0, lastProgressAt = 0, hungWarned = false;

  const sleep = (ms) => new Promise((r) => { const t = setTimeout(() => { wake = null; r(); }, ms); wake = () => { clearTimeout(t); wake = null; r(); }; });

  const notify = (status, extra) => {
    const payload = { status, text: `Venue watchdog ${status}: ${shown} - ${extra.detail}`, url: shown, ...extra, checked_at: ts(), host: os.hostname() };
    if (!hook) return;
    hookChain = hookChain.then(() => sendWebhook(hook, payload)).then((w) => { if (!w.ok) console.error(`${ts()} WEBHOOK FAILED (${originOnly(hook)}): ${w.detail}. The watchdog keeps running.`); }).catch(() => {});
  };

  const markDown = () => { if (downSince === null) downSince = Date.now(); };

  // Independent ticker: alerts must fire while the main loop is sleeping or waiting for a probe.
  const tick = setInterval(() => {
    const now = Date.now();
    if (downSince !== null && !alerted && now - downSince >= alertAfter * 1000) {
      alerted = true;
      const secs = Math.round((now - downSince) / 1000);
      log("ALERT DOWN", `no stream for ${secs}s (threshold ${alertAfter}s)`);
      notify("DOWN", { detail: `no stream for ${secs}s (threshold ${alertAfter}s)`, down_since: new Date(downSince).toISOString(), downtime_seconds: secs });
    }
    if (backupSpec && mode === "live" && downSince !== null && now - downSince >= backupAfter * 1000 && now >= backupGraceUntil) startBackup(Math.round((now - downSince) / 1000));
    if (hangAfter > 0 && child?.pid && runningSince !== null) checkHang(now);
    if (mode === "live" && !silentNow && downSince !== null && runningSince !== null && progressed && now - runningSince >= stable * 1000) {
      if (alerted) {
        const secs = Math.round((runningSince - downSince) / 1000);
        log("ALERT RECOVERED", `player stable for ${stable}s after ${secs}s down`);
        notify("RECOVERED", { detail: `player running again, stable for ${stable}s after ${secs}s down`, down_since: new Date(downSince).toISOString(), downtime_seconds: secs });
      } else log("RECOVERED", "short drop, below the alert threshold, no alert sent");
      alerted = false; downSince = null;
    }
  }, 500);

  /** Activity counter of a process (Linux): context switches of all its threads + CPU ticks. A player that is playing a live stream wakes
   *  up many times a second; a frozen (SIGSTOP), deadlocked or never-started one does not. (rchar in /proc/<pid>/io is NOT used: sockets are read with recv(), which it does not count.)
   *  null = cannot tell (no /proc): hang detection is then skipped. */
  const rchar = (pid) => {
    try {
      let sw = 0;
      for (const t of fs.readdirSync(`/proc/${pid}/task`)) { const st = fs.readFileSync(`/proc/${pid}/task/${t}/status`, "utf8"); for (const m of st.matchAll(/ctxt_switches:\s*(\d+)/g)) sw += Number(m[1]); }
      const stat = fs.readFileSync(`/proc/${pid}/stat`, "utf8"); const f = stat.slice(stat.lastIndexOf(")") + 2).split(" ");
      return sw + Number(f[11]) + Number(f[12]);
    } catch { return null; }
  };
  const checkHang = (now) => {
    const r = rchar(child.pid);
    if (r === null) { progressed = true; if (!hungWarned) { hungWarned = true; log("INFO", "cannot read /proc/<pid>: hang detection is OFF for this player"); } return; }
    if (lastRchar === null) { lastRchar = r; baseRchar = r; lastProgressAt = now; return; } // first sample is only the baseline (start-up work does not count)
    if (r >= lastRchar + 3) { lastRchar = r; lastProgressAt = now; if (r - baseRchar >= 50) progressed = true; return; }
    if (now - lastProgressAt >= hangAfter * 1000) {
      log("HUNG", `player pid ${child.pid} showed no activity for ${Math.round((now - lastProgressAt) / 1000)}s (threshold ${hangAfter}s): killing it`);
      markDown();
      try { process.kill(-child.pid, "SIGKILL"); } catch { try { process.kill(child.pid, "SIGKILL"); } catch { /* gone */ } }
      lastProgressAt = now; // do not log again before the exit event arrives
    }
  };
  const killMain = () => { const c = child; if (c?.pid) { try { process.kill(-c.pid, "SIGTERM"); } catch { /* gone */ } setTimeout(() => { try { process.kill(-c.pid, "SIGKILL"); } catch { /* gone */ } }, 3000).unref(); } };
  const runBackup = () => {
    if (stopping || mode !== "backup" || backupChild) return;
    const c = spawn(bexe, btokens.slice(1), { detached: true, stdio: ["ignore", "ignore", "ignore"] });
    backupChild = c; log("BACKUP_PLAYER_START", `pid ${c.pid}`);
    c.once("error", () => { backupChild = null; });
    c.once("exit", (code, sig) => { backupChild = null; if (!stopping && mode === "backup") { log("BACKUP_PLAYER_EXIT", `${sig ? "signal " + sig : "code " + code}; restarting in 1s`); setTimeout(runBackup, 1000); } });
  };
  const startBackup = (secs) => {
    mode = "backup"; healthySince = null;
    log("BACKUP_START", `downtime ${secs}s reached --backup-after ${backupAfter}s: main player stopped, local backup started`);
    notify("BACKUP_START", { detail: `local backup started after ${secs}s down`, down_since: new Date(downSince).toISOString(), downtime_seconds: secs });
    killMain(); runBackup(); wake?.();
  };
  const stopBackup = () => {
    mode = "live"; healthySince = null; backupGraceUntil = Date.now() + backupAfter * 1000; // the main player gets --backup-after seconds to prove itself before the backup may start again
    const c = backupChild; backupChild = null;
    log("BACKUP_STOP", `stream healthy for ${returnAfter}s: backup stopped, main player starting`);
    notify("BACKUP_STOP", { detail: `stream healthy for ${returnAfter}s; back on the live stream` });
    if (c?.pid) { try { process.kill(-c.pid, "SIGTERM"); } catch { /* gone */ } setTimeout(() => { try { process.kill(-c.pid, "SIGKILL"); } catch { /* gone */ } }, 3000).unref(); }
    wake?.();
  };
  /** Stream health loop: silence while the player runs, and "healthy long enough" while on backup. Only ever ADDS downtime for silence; unavailability is handled by the player loop. */
  async function healthLoop() {
    const W = Math.max(silenceAfter, 2) + 2;
    while (!stopping) {
      const watch = mode === "backup" || (silenceAfter > 0 && runningSince !== null && progressed);
      if (!watch) { await sleep(1000); continue; }
      let healthy = false, silent = false;
      const p = await probeHttp(url, 8000);
      if (p.ok && silenceAfter > 0) {
        try {
          const r = await detectSilence(url, { seconds: W, db: -50, minSec: silenceAfter });
          const ss = r.silence[0];
          if (r.timedOut || r.decoded < W * 0.5) healthy = false; else if (ss) silent = true; else healthy = true;
        } catch { healthy = false; }
      } else healthy = p.ok;
      if (stopping) break;
      if (silent) { if (!silentNow) { silentNow = true; markDown(); log("SILENT", `stream silent for at least ${silenceAfter}s while the player runs`); } healthySince = null; }
      else { if (silentNow) { silentNow = false; log("SILENCE_OVER", "stream has sound again"); } if (healthy) healthySince ??= Date.now(); else healthySince = null; }
      if (mode === "backup" && healthySince !== null && Date.now() - healthySince >= returnAfter * 1000) stopBackup();
      if (mode === "live" && !silent) await sleep(1000);
    }
  }

  /** Runs the player once; resolves when it exits. */
  const runPlayer = () => new Promise((resolve) => {
    let err = "";
    child = spawn(exe, argv, { detached: true, stdio: ["ignore", "ignore", "pipe"] }); // own process group so the whole tree can be stopped
    const started = Date.now();
    runningSince = started; progressed = hangAfter === 0; lastRchar = null; lastProgressAt = started; hungWarned = false;
    log("PLAYER_START", `pid ${child.pid}`);
    child.stderr.on("data", (d) => { err += d; if (err.length > 4000) err = err.slice(-2000); });
    child.once("error", (e) => { runningSince = null; child = null; resolve({ code: null, signal: null, ranMs: 0, tail: `could not start: ${e.message}` }); });
    child.once("exit", (code, signal) => {
      runningSince = null; child = null;
      resolve({ code, signal, ranMs: Date.now() - started, tail: err.trim().split("\n").slice(-2).join(" | ").slice(0, 300) });
    });
  });

  async function loop() {
    let backoff = 1;
    log("START", `player: ${path.basename(exe)}, alert-after ${alertAfter}s, stable ${stable}s, max-backoff ${maxBackoff}s`);
    while (!stopping) {
      if (mode === "backup") { await sleep(1000); continue; } // the health loop decides when to come back
      const p = await probeHttp(url, 8000);
      if (stopping) break;
      if (mode === "backup") continue;
      if (!p.ok) {
        markDown();
        log("PROBE_FAIL", `${p.detail}; retry in ${backoff}s`);
      } else {
        const r = await runPlayer();
        if (stopping) break;
        if (mode === "backup") continue; // killed on purpose by the switch to backup
        markDown(); // downtime counts from the moment the player dropped
        log("DROP", `player exited (${r.signal ? "signal " + r.signal : "code " + r.code}) after ${(r.ranMs / 1000).toFixed(1)}s${r.tail ? `; ${r.tail}` : ""}; reconnect in ${r.ranMs >= stable * 1000 ? 1 : backoff}s`);
        if (r.ranMs >= stable * 1000) backoff = 1;
      }
      await sleep(backoff * 1000);
      backoff = Math.min(backoff * 2, maxBackoff);
    }
  }

  let shuttingDown = false;
  async function shutdown(sig) {
    if (shuttingDown) return;
    shuttingDown = true; stopping = true;
    log("STOP", `received ${sig}`);
    wake?.();
    const c = child;
    if (c && c.pid) {
      const alive = () => { try { process.kill(c.pid, 0); return true; } catch { return false; } };
      try { process.kill(-c.pid, "SIGTERM"); } catch { /* already gone */ }
      for (let i = 0; i < 30 && alive(); i++) await new Promise((r) => setTimeout(r, 100));
      if (alive()) { try { process.kill(-c.pid, "SIGKILL"); } catch { /* gone */ } log("STOP", "player did not exit within 3s, killed"); }
    }
    const bc = backupChild;
    if (bc?.pid) { try { process.kill(-bc.pid, "SIGTERM"); } catch { /* gone */ } await new Promise((r) => setTimeout(r, 300)); try { process.kill(-bc.pid, "SIGKILL"); } catch { /* gone */ } }
    clearInterval(tick);
    await Promise.race([hookChain, new Promise((r) => setTimeout(r, 3000))]);
    process.exit(0);
  }
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));

  if (silenceAfter > 0 || backupSpec) healthLoop().catch((e) => console.error(`${ts()} health loop crashed: ${e.stack || e.message}`));
  loop().catch((e) => { console.error(`${ts()} watchdog loop crashed: ${e.stack || e.message}`); clearInterval(tick); process.exit(1); });
}

if (process.argv[1]?.endsWith("venue-watchdog.mjs")) main();
