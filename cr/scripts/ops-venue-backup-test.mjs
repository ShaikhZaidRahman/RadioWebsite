#!/usr/bin/env node
// Session 31 task 2: backup-player.mjs and the venue-watchdog's hang detection, silence detection and backup switching, against a REAL local
// Icecast 2.x, real ffmpeg sources and players, a frozen player (SIGSTOP and a player that never reads) and a silent stream.
// Not a real sound device (the "players" decode to /dev/null), not AzuraCast, not a venue receiver. Exit 2 = SKIPPED (tools missing).
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { has, startIcecast, startSource, waitMount, startHook, run, check, summary, sleep } from "./ops-testkit.mjs";
if (!["icecast2", "ffmpeg", "ps"].every(has)) { console.error("SKIPPED (not passed): needs icecast2, ffmpeg and ps"); process.exit(2); }
const WD = "scripts/ops/venue-watchdog.mjs", BP = "scripts/ops/backup-player.mjs";
const MARK = `crmain${process.pid}${Date.now() % 100000}`, BMARK = `crbak${process.pid}${Date.now() % 100000}`, HMARK = `crhang${process.pid}${Date.now() % 100000}`;
const PLAYER = `ffmpeg -nostdin -loglevel error -user_agent ${MARK} -i {url} -f null -`;
const BPLAYER = `ffmpeg -nostdin -loglevel error -re -i {file} -metadata title=${BMARK} -f null -`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "cr-vb-"));
const mk = (name, hz, sec = 3) => spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${hz}:sample_rate=44100:duration=${sec}`, "-ac", "2", path.join(tmp, name)]);
const music = path.join(tmp, "music"); fs.mkdirSync(music);
for (const [n, hz] of [["a.mp3", 330], ["b.mp3", 440]]) spawnSync("ffmpeg", ["-loglevel", "error", "-y", "-f", "lavfi", "-i", `sine=frequency=${hz}:sample_rate=44100:duration=3`, "-ac", "2", path.join(music, n)]);
fs.writeFileSync(path.join(music, "notes.txt"), "not audio"); fs.writeFileSync(path.join(music, "empty.mp3"), "");
const hangPlayer = path.join(tmp, "hang-player.mjs"); fs.writeFileSync(hangPlayer, `// ${HMARK}: a player that is running but never reads anything\nsetInterval(() => {}, 1e9);\n`);

const waitFor = async (fn, ms, step = 200) => { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(step); } return !!(await fn()); };
const start = (script, args, env = {}) => {
  const proc = spawn("node", [script, ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const o = { proc, o: "", e: "", exited: null }; proc.stdout.on("data", d => (o.o += d)); proc.stderr.on("data", d => (o.e += d));
  o.done = new Promise(r => proc.on("close", (code, sig) => { o.exited = { code, sig }; r(o.exited); })); return o;
};
const ps = async () => (await run("ps", ["-eo", "pid=,ppid=,comm=,args="])).out.split("\n").map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], comm: m[3], args: m[4] }));
const procs = async (mark, comm) => (await ps()).filter(p => p.args.includes(mark) && (!comm || p.comm === comm));
const hangProcs = async () => (await ps()).filter(p => p.comm === "node" && p.args.startsWith(`node ${hangPlayer} ${HMARK}`));
const count = (s, re) => (s.match(re) || []).length;
const at = (log, re) => { const m = log.match(new RegExp(`^(\\S+) (?:${re.source})`, "m")); return m ? Date.parse(m[1]) : null; };

const ice = await startIcecast(); const hook = await startHook();
let src = null, bp = null, wd = null;
const cleanup = [];
try {
  console.log(`local icecast on ${ice.base}`);
  // ---------- A. backup-player ----------
  check("A: no folder -> exit 2", (await run("node", [BP])).code === 2);
  check("A: missing folder -> exit 2", (await run("node", [BP, path.join(tmp, "nope")])).code === 2);
  check("A: --player without {file} -> exit 2", (await run("node", [BP, music, "--player", "ffmpeg -i x -f null -"])).code === 2);
  check("A: unknown player command -> exit 2", (await run("node", [BP, music, "--player", "no-such-player-xyz {file}"])).code === 2);
  check("A: bad --ext -> exit 2", (await run("node", [BP, music, "--ext", "mp3;rm"])).code === 2);
  bp = start(BP, [music, "--player", BPLAYER]);
  check("A: plays a.mp3 then b.mp3, then loops back to a.mp3", await waitFor(() => count(bp.o, /PLAY a\.mp3/g) >= 2 && /PLAY b\.mp3/.test(bp.o), 15000), bp.o);
  check("A: ignores notes.txt and the empty file", !/notes\.txt|empty\.mp3/.test(bp.o), bp.o);
  mk("c.mp3", 550, 2); fs.copyFileSync(path.join(tmp, "c.mp3"), path.join(music, "c.mp3"));
  check("A: a file added while running is played in a later pass", await waitFor(() => /PLAY c\.mp3/.test(bp.o), 12000), bp.o);
  bp.proc.kill("SIGTERM");
  const ex = await Promise.race([bp.done, sleep(8000).then(() => null)]);
  check("A: SIGTERM -> exit 0 and STOP logged", ex && ex.code === 0 && /STOP received SIGTERM/.test(bp.o), JSON.stringify(ex));
  await sleep(300); check("A: no orphan backup ffmpeg", (await procs(BMARK, "ffmpeg")).length === 0);
  // no network at all: run inside an empty network namespace when the sandbox allows it
  const probe = spawnSync("unshare", ["-n", "true"]);
  if (probe.status === 0) {
    const nn = spawn("unshare", ["-n", "node", BP, music, "--player", BPLAYER], { stdio: ["ignore", "pipe", "pipe"] }); let o = ""; nn.stdout.on("data", d => (o += d));
    check("A: plays with NO network at all (empty network namespace)", await waitFor(() => /PLAY a\.mp3/.test(o) && /PLAY b\.mp3/.test(o), 12000), o);
    spawnSync("pkill", ["-TERM", "-f", BMARK]); nn.kill("SIGTERM"); await sleep(500);
  } else check("A: plays with NO network (unshare -n not allowed here: checked only that the script makes no network call by reading it)", !/fetch\(|node:http|node:net|node:dns/.test(fs.readFileSync(BP, "utf8")));
  const emptyDir = path.join(tmp, "empty"); fs.mkdirSync(emptyDir);
  bp = start(BP, [emptyDir, "--player", BPLAYER]);
  check("A: empty folder -> WAIT logged once, no crash", await waitFor(() => /WAIT no audio files/.test(bp.o), 4000) && bp.exited === null);
  fs.copyFileSync(path.join(tmp, "c.mp3"), path.join(emptyDir, "x.mp3"));
  check("A: starts playing once a file appears (polls every 5 s)", await waitFor(() => /PLAY x\.mp3/.test(bp.o), 9000), bp.o);
  check("A: WAIT is not repeated every poll", count(bp.o, /WAIT/g) === 1);
  bp.proc.kill("SIGTERM"); await Promise.race([bp.done, sleep(6000)]); bp = null;

  // ---------- B. watchdog option checks ----------
  const u = ice.base + "/wd";
  const bk = `node ${BP} ${music}`;
  check("B: --backup with {url} -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--backup", "node x {url}"])).code === 2);
  check("B: --backup command not found -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--backup", "no-such-xyz"])).code === 2);
  check("B: --backup-after 0 -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--backup", bk, "--backup-after", "0"])).code === 2);
  check("B: --return-after 0 -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--backup", bk, "--return-after", "0"])).code === 2);
  check("B: --hang-after 1 -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--hang-after", "1"])).code === 2);
  check("B: --silence-after 1 -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--silence-after", "1"])).code === 2);

  // ---------- C. a real player frozen with SIGSTOP: detected, killed, restarted; no backup (downtime stays below --backup-after) ----------
  src = startSource(ice, "/wd", "tone"); check("C: test source is up", await waitMount(ice, "/wd"));
  const env = { CR_BACKUP_PLAYER: BPLAYER };
  wd = start(WD, [u, "--player", PLAYER, "--alert-after", "20", "--stable", "3", "--hang-after", "4", "--silence-after", "0", "--backup", bk, "--backup-after", "40", "--return-after", "5", "--webhook", hook.url], env);
  check("C: player starts", await waitFor(async () => (await procs(MARK, "ffmpeg")).length === 1, 10000), wd.o + wd.e);
  await sleep(3500);
  const pid1 = (await procs(MARK, "ffmpeg"))[0]?.pid;
  check("C: a healthy player is NOT called hung after 3.5 s", !/HUNG/.test(wd.o));
  process.kill(pid1, "SIGSTOP");
  const tStop = Date.now();
  check("C: frozen (SIGSTOP) player -> HUNG logged after at least hang-after (4 s) without activity, within 9 s", await waitFor(() => /HUNG/.test(wd.o), 9000) && /no activity for [4-9]s/.test(wd.o), wd.o);
  check("C: the frozen player was killed and a NEW player is running", await waitFor(async () => { const p = await procs(MARK, "ffmpeg"); return p.length === 1 && p[0].pid !== pid1; }, 10000), wd.o);
  check("C: no backup was started (downtime below --backup-after)", !/BACKUP_START/.test(wd.o) && (await procs(BMARK, "ffmpeg")).length === 0);
  wd.proc.kill("SIGTERM"); await Promise.race([wd.done, sleep(8000)]); await sleep(300);
  check("C: after SIGTERM no player is left", (await procs(MARK, "ffmpeg")).length === 0);
  await src.stop(); src = null; wd = null;

  // ---------- D. a player that runs but never reads (hung from the start): repeated HUNG, then the backup takes over ----------
  src = startSource(ice, "/wd", "tone"); await waitMount(ice, "/wd"); hook.hits.length = 0;
  wd = start(WD, [u, "--player", `node ${hangPlayer} ${HMARK} {url}`, "--alert-after", "6", "--stable", "2", "--hang-after", "3", "--silence-after", "0", "--backup", bk, "--backup-after", "8", "--return-after", "5", "--webhook", hook.url], env);
  check("D: hung player is killed (HUNG) and tried again", await waitFor(() => count(wd.o, /HUNG/g) >= 1 && count(wd.o, /PLAYER_START/g) >= 2, 14000), wd.o);
  check("D: no RECOVERED while the player never reads data", !/ALERT RECOVERED|RECOVERED short/.test(wd.o), wd.o);
  check("D: after --backup-after the backup starts (BACKUP_START) and exactly one backup ffmpeg plays", await waitFor(async () => /BACKUP_START/.test(wd.o) && (await procs(BMARK, "ffmpeg")).length === 1, 12000), wd.o);
  const dStart = at(wd.o, /DROP|HUNG/), bStart = at(wd.o, /BACKUP_START/);
  check("D: the backup did not start before --backup-after (8 s) of downtime", dStart && bStart && bStart - dStart >= 7500, `${bStart - dStart} ms`);
  const dGone = await waitFor(async () => (await hangProcs()).length === 0, 4000);
  check("D: the hung main player is gone when the backup runs (never both)", dGone, JSON.stringify(await hangProcs()) + "\n" + wd.o);
  check("D: DOWN and BACKUP_START webhooks sent, DOWN once", await waitFor(() => hook.hits.some(h => h.status === "BACKUP_START"), 5000) && count(JSON.stringify(hook.hits.map(h => h.status)), /DOWN/g) === 1, JSON.stringify(hook.hits.map(h => h.status)));
  wd.proc.kill("SIGTERM"); await Promise.race([wd.done, sleep(8000)]); await sleep(500);
  check("D: SIGTERM stops the backup too (no orphan)", (await procs(BMARK, "ffmpeg")).length === 0 && (await hangProcs()).length === 0, JSON.stringify(await procs(BMARK)));
  await src.stop(); src = null; wd = null;

  // ---------- E. silent stream: player runs fine, stream has no sound -> SILENT, DOWN, backup; sound returns -> back after --return-after ----------
  hook.hits.length = 0;
  src = startSource(ice, "/sil", "silent"); await waitMount(ice, "/sil");
  const us = ice.base + "/sil";
  wd = start(WD, [us, "--player", PLAYER, "--alert-after", "4", "--stable", "2", "--hang-after", "10", "--silence-after", "3", "--backup", bk, "--backup-after", "6", "--return-after", "6", "--webhook", hook.url], env);
  check("E: the player itself keeps running on a silent stream", await waitFor(async () => (await procs(MARK, "ffmpeg")).length === 1, 10000), wd.o + wd.e);
  check("E: silent stream -> SILENT logged (player never exited)", await waitFor(() => /SILENT/.test(wd.o), 25000) && !/DROP|HUNG/.test(wd.o), wd.o);
  check("E: DOWN webhook for the silent stream", await waitFor(() => hook.hits.some(h => h.status === "DOWN"), 12000), JSON.stringify(hook.hits.map(h => h.status)));
  check("E: backup starts after --backup-after (6 s) and the main player is stopped", await waitFor(async () => /BACKUP_START/.test(wd.o) && (await procs(BMARK, "ffmpeg")).length === 1 && (await procs(MARK, "ffmpeg")).length === 0, 15000), wd.o);
  const sil = at(wd.o, /SILENT/), bk0 = at(wd.o, /BACKUP_START/);
  check("E: BACKUP_START came at least 6 s after the silence was first counted as downtime", sil && bk0 && bk0 - sil >= 5500, `${bk0 - sil} ms`);
  // a short return of sound (< --return-after) must NOT switch back
  await src.stop(); src = startSource(ice, "/sil", "tone"); await waitMount(ice, "/sil");
  await sleep(3000); await src.stop(); src = null;
  await sleep(5000);
  check("E: sound back for only ~3 s (< 6 s) does NOT switch back", !/BACKUP_STOP/.test(wd.o), wd.o);
  // real return
  src = startSource(ice, "/sil", "tone"); await waitMount(ice, "/sil"); const tTone = Date.now();
  check("E: sound back for good -> BACKUP_STOP, backup stopped", await waitFor(async () => /BACKUP_STOP/.test(wd.o) && (await procs(BMARK, "ffmpeg")).length === 0, 40000), wd.o);
  const tStop2 = at(wd.o, /BACKUP_STOP/);
  check("E: BACKUP_STOP came at least 5 s after the stream became healthy (--return-after 6)", tStop2 - tTone >= 5000, `${tStop2 - tTone} ms`);
  check("E: the main player is running again (new ffmpeg)", await waitFor(async () => (await procs(MARK, "ffmpeg")).length === 1, 12000), wd.o);
  check("E: RECOVERED webhook after the main player is stable", await waitFor(() => hook.hits.some(h => h.status === "RECOVERED"), 15000), JSON.stringify(hook.hits.map(h => h.status)));
  check("E: webhook order DOWN, BACKUP_START, BACKUP_STOP, RECOVERED", JSON.stringify(hook.hits.map(h => h.status).filter((s, i, a) => a.indexOf(s) === i)) === JSON.stringify(["DOWN", "BACKUP_START", "BACKUP_STOP", "RECOVERED"]), JSON.stringify(hook.hits.map(h => h.status)));
  check("E: no password or webhook URL printed", !(wd.o + wd.e).includes(hook.url));
  wd.proc.kill("SIGTERM"); await Promise.race([wd.done, sleep(8000)]); wd = null;
} catch (e) {
  check("test run completed without an exception", false, e.stack || String(e));
} finally {
  for (const w of [wd, bp]) if (w && w.exited === null) w.proc.kill("SIGKILL");
  for (const m of [MARK, BMARK, HMARK]) for (const p of await procs(m)) { try { process.kill(p.pid, "SIGKILL"); } catch { /* gone */ } }
  await src?.stop(); await hook.close(); await ice.cleanup(); fs.rmSync(tmp, { recursive: true, force: true });
}
const ok = summary("ops-venue-backup-test (local Icecast 2.x + ffmpeg; players decode to /dev/null; NOT a sound device, NOT AzuraCast, NOT a venue receiver)");
process.exit(ok ? 0 : 1);
