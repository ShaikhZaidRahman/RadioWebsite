#!/usr/bin/env node
// Tests scripts/ops/venue-watchdog.mjs against a REAL local Icecast 2.x, real ffmpeg sources, a real ffmpeg "player" and a local
// webhook receiver: running, source killed (drop + DOWN), source restored (restart + RECOVERED), player SIGKILLed (restarted,
// no alert), SIGTERM (no orphan player). Not AzuraCast, not a real venue receiver. Exit 2 = SKIPPED (tools missing).
import { spawn } from "node:child_process";
import { has, startIcecast, startSource, waitMount, startHook, run, check, summary, sleep } from "./ops-testkit.mjs";
if (![ "icecast2", "ffmpeg", "ps"].every(has)) { console.error("SKIPPED (not passed): needs icecast2, ffmpeg and ps"); process.exit(2); }
const WD = "scripts/ops/venue-watchdog.mjs";
const MARK = `crwd${process.pid}${Date.now() % 100000}`; // unique marker in the player's command line, to find players in `ps`
const PLAYER = `ffmpeg -nostdin -loglevel error -user_agent ${MARK} -i {url} -f null -`;

async function waitFor(fn, ms, step = 200) { const end = Date.now() + ms; while (Date.now() < end) { if (await fn()) return true; await sleep(step); } return !!(await fn()); }
/** Starts the watchdog; returns {proc, out(), err(), exited}. */
function startWd(args, env = {}) {
  const proc = spawn("node", [WD, ...args], { env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
  const o = { proc, o: "", e: "", exited: null };
  proc.stdout.on("data", (d) => (o.o += d)); proc.stderr.on("data", (d) => (o.e += d));
  o.done = new Promise((r) => proc.on("close", (code, sig) => { o.exited = { code, sig }; r(o.exited); }));
  return o;
}
/** Player processes (comm ffmpeg, our marker). parent = restrict to children of that pid. */
async function players(parent) {
  const r = await run("ps", ["-eo", "pid=,ppid=,comm=,args="]);
  return r.out.split("\n").map((l) => l.trim().match(/^(\d+)\s+(\d+)\s+(\S+)\s+(.*)$/)).filter(Boolean)
    .map((m) => ({ pid: Number(m[1]), ppid: Number(m[2]), comm: m[3], args: m[4] }))
    .filter((p) => p.comm === "ffmpeg" && p.args.includes(MARK) && (parent === undefined || p.ppid === parent));
}
const count = (s, re) => (s.match(re) || []).length;

const ice = await startIcecast();
const hook = await startHook();
let src = null, wd = null, wd2 = null;
try {
  console.log(`local icecast on ${ice.base}`);

  // --- usage errors (exit 2) ---
  const u = ice.base + "/wd";
  check("no URL -> exit 2", (await run("node", [WD, "--player", PLAYER])).code === 2);
  check("ftp:// URL -> exit 2", (await run("node", [WD, "ftp://x/y", "--player", PLAYER])).code === 2);
  check("no --player -> exit 2", (await run("node", [WD, u])).code === 2);
  check("--player without {url} -> exit 2", (await run("node", [WD, u, "--player", "ffmpeg -i x -f null -"])).code === 2);
  const nf = await run("node", [WD, u, "--player", "no-such-player-xyz {url}"]);
  check("player command not found -> exit 2 and says so", nf.code === 2 && /not found/.test(nf.err), nf.err);
  check("bad --alert-after -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--alert-after", "0"])).code === 2);
  check("--stable not shorter than --alert-after -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--alert-after", "5", "--stable", "5"])).code === 2);
  check("bad webhook scheme -> exit 2", (await run("node", [WD, u, "--player", PLAYER, "--webhook", "file:///etc/passwd"])).code === 2);

  // --- (1) running: source up, watchdog starts a player, no alert; credentials in URL are masked ---
  src = startSource(ice, "/wd", "tone"); check("test source is up", await waitMount(ice, "/wd"));
  wd = startWd([`http://listener:s3cret@127.0.0.1:${ice.port}/wd`, "--player", PLAYER, "--alert-after", "6", "--stable", "3", "--max-backoff", "4", "--webhook", hook.url]);
  check("(1) watchdog starts a player (PLAYER_START logged, one ffmpeg child)", await waitFor(async () => /PLAYER_START/.test(wd.o) && (await players(wd.proc.pid)).length === 1, 10000), wd.o + wd.e);
  const firstPid = (await players(wd.proc.pid))[0]?.pid;
  await sleep(4000);
  check("(1) still the same player after 4 s, no DROP, no webhook", (await players(wd.proc.pid))[0]?.pid === firstPid && !/DROP/.test(wd.o) && hook.hits.length === 0, wd.o);
  check("(1) credentials masked in the log (no 's3cret')", /\*\*\*@/.test(wd.o) && !/s3cret/.test(wd.o + wd.e));

  // --- (2) kill the source: player exits, DROP, one DOWN after --alert-after ---
  await src.stop();
  check("(2) source killed -> DROP logged", await waitFor(() => /DROP/.test(wd.o), 10000), wd.o);
  check("(2) player is gone and the stream is probed instead (PROBE_FAIL), not restarted blindly", await waitFor(async () => (await players(wd.proc.pid)).length === 0 && /PROBE_FAIL/.test(wd.o), 10000), wd.o);
  check("(2) exactly one DOWN webhook within ~15 s", await waitFor(() => hook.hits.length >= 1, 15000), JSON.stringify(hook.hits));
  await sleep(3500); // stay down: must not repeat
  check("(2) DOWN payload: status, text, masked url, downtime >= 6, no password", hook.hits.length === 1 && hook.hits[0].status === "DOWN" && /DOWN/.test(hook.hits[0].text) && /\*\*\*@/.test(hook.hits[0].url) && hook.hits[0].downtime_seconds >= 6 && !JSON.stringify(hook.hits).includes("s3cret"), JSON.stringify(hook.hits));
  check("(2) still only one DOWN after 3.5 s more of downtime (no repeat)", hook.hits.length === 1, String(hook.hits.length));
  check("(2) back-off grows 1 s, 2 s, 4 s and stops at --max-backoff 4", await waitFor(() => /retry in 4s/.test(wd.o), 8000) && /reconnect in 1s/.test(wd.o) && /retry in 2s/.test(wd.o) && !/retry in 8s/.test(wd.o), wd.o);

  // --- (3) restore the source: player restarts, one RECOVERED after --stable ---
  src = startSource(ice, "/wd", "tone"); await waitMount(ice, "/wd");
  check("(3) source back -> player restarted (a new ffmpeg child)", await waitFor(async () => { const p = await players(wd.proc.pid); return p.length === 1 && p[0].pid !== firstPid; }, 15000), wd.o);
  check("(3) exactly one RECOVERED webhook after the player ran --stable seconds", await waitFor(() => hook.hits.length >= 2, 12000) && hook.hits[1].status === "RECOVERED" && hook.hits[1].downtime_seconds >= 6, JSON.stringify(hook.hits));
  await sleep(1500);
  check("(3) no further webhooks (2 total: DOWN, RECOVERED)", hook.hits.length === 2, JSON.stringify(hook.hits.map((h) => h.status)));

  // --- (4) SIGKILL the player: restarted quickly, drop shorter than --alert-after sends nothing ---
  const before = (await players(wd.proc.pid))[0];
  const dropsBefore = count(wd.o, /DROP/g);
  process.kill(before.pid, "SIGKILL");
  check("(4) player SIGKILLed -> DROP logged with signal SIGKILL", await waitFor(() => count(wd.o, /DROP/g) === dropsBefore + 1 && /signal SIGKILL/.test(wd.o), 5000), wd.o);
  check("(4) a NEW player is running within a few seconds", await waitFor(async () => { const p = await players(wd.proc.pid); return p.length === 1 && p[0].pid !== before.pid; }, 8000), wd.o);
  await sleep(4500); // past --stable so the quiet recovery is logged
  check("(4) short drop: no extra webhook, logged as a quiet recovery", hook.hits.length === 2 && / RECOVERED [^\n]*short drop/.test(wd.o), `${hook.hits.length} hits ${JSON.stringify(hook.hits.map((h) => h.status + ":" + h.detail))}\n${wd.o}`);

  // --- (5) SIGTERM the watchdog: exits 0, the player is stopped, no orphan ---
  wd.proc.kill("SIGTERM");
  const ex = await Promise.race([wd.done, sleep(8000).then(() => null)]);
  check("(5) SIGTERM -> watchdog exits with code 0 within 8 s", ex && ex.code === 0, JSON.stringify(ex));
  check("(5) STOP logged", /STOP .*received SIGTERM/.test(wd.o));
  await sleep(300);
  check("(5) no orphan player left (no ffmpeg with our marker)", (await players()).length === 0, JSON.stringify(await players()));

  // --- (6) stream never up at start + failing webhook: alert attempted, watchdog survives, then exits cleanly ---
  hook.hits.length = 0; hook.state.status = 500;
  wd2 = startWd([ice.base + "/nomount", "--player", PLAYER, "--alert-after", "2", "--max-backoff", "1", "--webhook", hook.url]);
  check("(6) stream not available at start: PROBE_FAIL, no player started", await waitFor(() => /PROBE_FAIL/.test(wd2.o), 6000) && (await players()).length === 0, wd2.o);
  check("(6) DOWN alert attempted; webhook answering 500 -> WEBHOOK FAILED on stderr (after one retry)", await waitFor(() => /WEBHOOK FAILED/.test(wd2.e), 15000) && hook.hits.length === 2, `${hook.hits.length} hits; ${wd2.e}`);
  check("(6) watchdog is still running after the failed webhook", wd2.exited === null);
  wd2.proc.kill("SIGINT");
  const ex2 = await Promise.race([wd2.done, sleep(8000).then(() => null)]);
  check("(6) SIGINT -> exit 0", ex2 && ex2.code === 0, JSON.stringify(ex2));
  hook.state.status = 200;

  // --- (7) CR_WATCHDOG_WEBHOOK environment variable works and is not printed ---
  hook.hits.length = 0;
  wd2 = startWd([ice.base + "/nomount", "--player", PLAYER, "--alert-after", "1", "--max-backoff", "1"], { CR_WATCHDOG_WEBHOOK: hook.url });
  check("(7) env webhook receives DOWN; URL not printed", await waitFor(() => hook.hits.length === 1 && hook.hits[0].status === "DOWN", 8000) && !(wd2.o + wd2.e).includes(hook.url), JSON.stringify(hook.hits));
  wd2.proc.kill("SIGTERM"); await Promise.race([wd2.done, sleep(8000)]);
  wd2 = null;
} catch (e) {
  check("test run completed without an exception", false, e.stack || String(e));
} finally {
  for (const w of [wd, wd2]) { if (w && w.exited === null) w.proc.kill("SIGKILL"); }
  for (const p of await players()) { try { process.kill(p.pid, "SIGKILL"); } catch { /* gone */ } }
  await src?.stop(); await hook.close(); await ice.cleanup();
}
const ok = summary("ops-watchdog-test (local Icecast 2.x + ffmpeg only; NOT AzuraCast, NOT a venue receiver)");
process.exit(ok ? 0 : 1);
