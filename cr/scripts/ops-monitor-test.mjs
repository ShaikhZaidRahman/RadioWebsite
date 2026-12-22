#!/usr/bin/env node
// Tests scripts/ops/stream-monitor.mjs against a REAL local Icecast 2.x and real ffmpeg sources (tone, silent, tone-with-gap,
// dropping source), plus a local webhook receiver. Not AzuraCast, not a real station. Exit 2 = SKIPPED (tools missing).
import { has, startIcecast, startSource, waitMount, startHook, run, check, summary, sleep } from "./ops-testkit.mjs";
if (!["icecast2", "ffmpeg"].every(has)) { console.error("SKIPPED (not passed): needs icecast2 and ffmpeg"); process.exit(2); }
const MON = "scripts/ops/stream-monitor.mjs";
const mon = (url, ...extra) => run("node", [MON, url, "--seconds", "7", "--silence-sec", "2", ...extra]);
const ice = await startIcecast();
const hook = await startHook();
const srcs = [];
try {
  console.log(`local icecast on ${ice.base}`);
  // --- usage errors (exit 2) ---
  check("no URL -> exit 2", (await run("node", [MON])).code === 2);
  check("ftp:// URL -> exit 2", (await run("node", [MON, "ftp://x/y"])).code === 2);
  check("--silence-sec >= --seconds -> exit 2", (await run("node", [MON, ice.base + "/x", "--seconds", "5", "--silence-sec", "5"])).code === 2);
  check("bad --silence-db -> exit 2", (await run("node", [MON, ice.base + "/x", "--silence-db", "5"])).code === 2);
  check("bad webhook scheme -> exit 2", (await run("node", [MON, ice.base + "/x", "--webhook", "file:///etc/passwd"])).code === 2);

  // --- unavailable ---
  let r = await mon(ice.base + "/nomount");
  check("mount without a source (HTTP 404) -> exit 3", r.code === 3 && /UNAVAILABLE/.test(r.out) && /404/.test(r.out), r.out);

  // --- healthy tone ---
  srcs.push(startSource(ice, "/tone", "tone")); await waitMount(ice, "/tone");
  r = await mon(ice.base + "/tone");
  check("non-silent tone -> exit 0 OK", r.code === 0 && /\bOK\b/.test(r.out), r.out + r.err);
  r = await run("node", [MON, ice.base + "/tone", "--seconds", "7", "--silence-sec", "2", "--json"]);
  let j; try { j = JSON.parse(r.out); } catch { j = {}; }
  check("--json output has status OK, exit_code 0 and parses", j.status === "OK" && j.exit_code === 0, r.out);
  r = await mon(`http://listener:s3cret@127.0.0.1:${ice.port}/tone`);
  check("credentials in URL work and are masked in output", r.code === 0 && !/s3cret/.test(r.out + r.err) && /\*\*\*@/.test(r.out), r.out + r.err);

  // --- silent source ---
  srcs.push(startSource(ice, "/silent", "silent")); await waitMount(ice, "/silent");
  r = await mon(ice.base + "/silent");
  check("fully silent source -> exit 1 SILENT", r.code === 1 && /SILENT/.test(r.out), r.out + r.err);

  // --- tone, then a long gap inside the sample ---
  srcs.push(startSource(ice, "/gap", "tone-gap", [2, 400])); await waitMount(ice, "/gap");
  await sleep(2500); // past t=2 so the silence is already running
  r = await mon(ice.base + "/gap");
  check("source that goes silent -> exit 1 and names a start time", r.code === 1 && /silence below -50 dB from/.test(r.out), r.out);

  // --- short silence below the threshold must NOT alarm ---
  srcs.push(startSource(ice, "/short", "tone-gap", [3, 4])); await waitMount(ice, "/short");
  r = await run("node", [MON, ice.base + "/short", "--seconds", "9", "--silence-sec", "3"]);
  // the 1 s gap starts at t=3 of the SOURCE clock; the sample covers it; 1 s < 3 s so this must be OK
  check("1 s dropout shorter than --silence-sec 3 -> exit 0 (no false alarm)", r.code === 0, r.out);

  // --- source dies in the middle of the sample ---
  const dying = startSource(ice, "/dying", "tone"); await waitMount(ice, "/dying");
  const pending = run("node", [MON, ice.base + "/dying", "--seconds", "12", "--silence-sec", "2"]);
  await sleep(4000); await dying.stop();
  r = await pending;
  check("stream drops mid-sample -> exit 3 UNAVAILABLE (ended early)", r.code === 3 && /ended or dropped/.test(r.out), r.out + r.err);

  // --- webhook ---
  hook.hits.length = 0;
  r = await mon(ice.base + "/silent", "--webhook", hook.url);
  check("webhook receives one POST on SILENT with status/exit_code/text", hook.hits.length === 1 && hook.hits[0].status === "SILENT" && hook.hits[0].exit_code === 1 && /SILENT/.test(hook.hits[0].text), JSON.stringify(hook.hits));
  hook.hits.length = 0;
  r = await mon(ice.base + "/tone", "--webhook", hook.url);
  check("webhook NOT called when OK", r.code === 0 && hook.hits.length === 0);
  r = await mon(ice.base + "/tone", "--webhook", hook.url, "--webhook-on-ok");
  check("--webhook-on-ok sends on OK", hook.hits.length === 1 && hook.hits[0].status === "OK", JSON.stringify(hook.hits));
  hook.hits.length = 0;
  r = await run("node", [MON, ice.base + "/nomount", "--seconds", "7", "--silence-sec", "2", "--webhook", hook.url]);
  check("webhook sent on UNAVAILABLE with exit 3", r.code === 3 && hook.hits.length === 1 && hook.hits[0].status === "UNAVAILABLE", r.out);
  hook.state.status = 500; hook.hits.length = 0;
  r = await mon(ice.base + "/silent", "--webhook", hook.url);
  check("webhook answering 500: stderr WEBHOOK FAILED and exit code still 1", r.code === 1 && /WEBHOOK FAILED/.test(r.err), r.err);
  check("webhook retried once (2 attempts)", hook.hits.length === 2, String(hook.hits.length));
  for (const bad of ["http://hookuser:hookpass@127.0.0.1:1/hook", "http://hookuser:hookpass@[bad/hook"]) {
    r = await mon(ice.base + "/silent", "--webhook", bad);
    check("webhook URL with credentials: failure reported, password not printed", r.code === 1 && /WEBHOOK FAILED/.test(r.err) && !/hookpass/.test(r.out + r.err), r.out + r.err);
  }
  r = await mon(ice.base + "/silent", "--webhook", "http://127.0.0.1:1/hook");
  check("unreachable webhook: WEBHOOK FAILED and exit code still 1", r.code === 1 && /WEBHOOK FAILED/.test(r.err), r.err);
  hook.state.status = 200;
  r = await run("node", [MON, ice.base + "/silent", "--seconds", "7", "--silence-sec", "2"], { env: { ...process.env, CR_MONITOR_WEBHOOK: hook.url } });
  check("CR_MONITOR_WEBHOOK environment variable works and the URL is not printed", r.code === 1 && !r.out.includes(hook.url) && !r.err.includes(hook.url));

  // --- icecast itself down ---
  for (const s of srcs) await s.stop();
  await ice.stop();
  r = await mon(ice.base + "/tone");
  check("Icecast not running (connection refused) -> exit 3", r.code === 3 && /cannot connect/.test(r.out), r.out);
} finally {
  for (const s of srcs) { try { s.proc.kill("SIGKILL"); } catch {} }
  await hook.close(); await ice.cleanup();
}
process.exit(summary("ops-monitor-test") ? 0 : 1);
