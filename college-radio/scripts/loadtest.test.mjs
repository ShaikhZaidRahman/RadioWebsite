// Tests for scripts/loadtest.mjs: argument parsing, the pass/fail rule (more than 1% failures, or a saturated generator), --steps, --merge, --help.
// No network beyond 127.0.0.1. Run: npm run test:loadtest
import http from "node:http"; import fs from "node:fs"; import os from "node:os"; import path from "node:path"; import { spawn } from "node:child_process"; import { fileURLToPath } from "node:url";
import { parseArgs, parseSteps, verdict, mergeReports, mergeFiles, stagesOf, bucketOf, pctFromHist, parsePlaylist, SATURATED_LAG_MS, buildConfig } from "./loadtest.mjs";
const HERE = path.dirname(fileURLToPath(import.meta.url)); const TOOL = path.join(HERE, "loadtest.mjs");
let fails = 0; const ok = (c, m, d) => { if (c) console.log("ok - " + m); else { fails++; console.log("FAIL - " + m, d ?? ""); } };
const eq = (a, b, m) => ok(JSON.stringify(a) === JSON.stringify(b), m, `${JSON.stringify(a)} !== ${JSON.stringify(b)}`);
const throws = (f, re, m) => { try { f(); ok(false, m + " (did not throw)"); } catch (e) { ok(re.test(String(e.message)), m, e.message); } };

// ---- parsing
eq(parseArgs(["--base", "http://x", "--json", "--listeners", "5"]).listeners, "5", "parseArgs: value option");
ok(parseArgs(["--json", "a.json"])._[0] === "a.json" && parseArgs(["--json", "a.json"]).json === true, "parseArgs: --json does not swallow the next word");
eq(parseArgs(["--merge", "a.json", "b.json"])._, ["a.json", "b.json"], "parseArgs: --merge takes positional files");
eq(parseSteps("1000,5000,10000,15000,18000"), [1000, 5000, 10000, 15000, 18000], "parseSteps: the documented list");
for (const bad of ["", "0", "20001", "1,,2", "1.5", "a", Array.from({ length: 21 }, () => 1).join(",")]) throws(() => parseSteps(bad), /--steps/, `parseSteps rejects "${bad.slice(0, 20)}"`);
throws(() => buildConfig(parseArgs([])), /--base/, "buildConfig needs --base");
throws(() => buildConfig(parseArgs(["--base", "http://x", "--duration", "0"])), /--duration/, "buildConfig range-checks --duration");
eq(buildConfig(parseArgs(["--base", "http://x/", "--steps", "10,20"])).steps, [10, 20], "buildConfig keeps --steps, strips the trailing slash");

// ---- the pass/fail rule
const rep = (over = {}) => ({ target: "http://a", instances: 1, listeners: 10, durationSec: 10, totalRequests: 1000, requestsPerSec: 100, failed: 0, errorRatePct: 0, bytes: 8e6, megabitsPerSec: 6.4,
  generatorEventLoopLagMs: { mean: 2, max: 20 }, saturated: false, notice: "n", byKind: { playlist: { requests: 1000, ok: 1000, non2xx: 0, networkErrors: 0, errorsByKind: {}, statuses: { 200: 1000 }, p50ms: 3, p95ms: 5, p99ms: 7, maxMs: 9, bytes: 8e6, latencyHistogram: { [bucketOf(3)]: 900, [bucketOf(9)]: 100 } } }, ...over });
ok(verdict(rep(), 1).pass, "verdict: clean run passes");
ok(verdict(rep({ errorRatePct: 1 }), 1).pass, "verdict: exactly 1% failures still passes (limit is 'above')");
ok(!verdict(rep({ errorRatePct: 1.01 }), 1).pass, "verdict: 1.01% failures fails");
ok(!verdict(rep({ saturated: true, generatorEventLoopLagMs: { mean: 9, max: SATURATED_LAG_MS + 1 } }), 1).pass, "verdict: saturated generator fails even with 0 failures");
ok(verdict(rep({ errorRatePct: 3 }), 5).pass, "verdict: --max-error-rate 5 allows 3%");
ok(/saturated/.test(verdict(rep({ saturated: true }), 1).reasons.join()), "verdict names the saturation");

// ---- histogram and merge
ok(bucketOf(1) === 0 && bucketOf(0.2) === 0 && bucketOf(1.3) === 2 && bucketOf(100) > bucketOf(10), "bucketOf is monotonic");
const h = { [bucketOf(3)]: 900, [bucketOf(9)]: 100 };
ok(pctFromHist(h, 50) >= 3 && pctFromHist(h, 50) <= 3.7, "pctFromHist: p50 is in the 3 ms bucket", pctFromHist(h, 50));
ok(pctFromHist(h, 99) >= 9 && pctFromHist(h, 99) <= 11, "pctFromHist: p99 is in the 9 ms bucket", pctFromHist(h, 99));
ok(pctFromHist({}, 50) === null, "pctFromHist: empty is null");
const a = rep(), b = rep({ listeners: 20, totalRequests: 3000, failed: 30, errorRatePct: 1, generatorEventLoopLagMs: { mean: 4, max: 60 }, bytes: 1e6 });
const m = mergeReports([a, b], 1);
ok(m.listeners === 30 && m.totalRequests === 4000 && m.failed === 30 && m.instances === 2 && m.bytes === 9e6, "mergeReports adds listeners, requests, failures, bytes, instances");
ok(m.errorRatePct === 0.75 && m.verdict.pass, "mergeReports recomputes the failure rate from the totals (0.75%)", m.errorRatePct);
ok(m.generatorEventLoopLagMs.max === 60 && !m.saturated, "mergeReports: lag max is the max");
ok(mergeReports([a, rep({ saturated: true, generatorEventLoopLagMs: { mean: 1, max: 900 } })], 1).saturated, "mergeReports: any saturated instance saturates the merge");
ok(m.byKind.playlist.requests === 2000 && m.byKind.playlist.statuses[200] === 2000 && m.byKind.playlist.p99ms >= 9, "mergeReports: per-kind counts and histogram percentile");
eq(stagesOf({ stages: [a, b] }).length, 2, "stagesOf: multi-stage file");
throws(() => stagesOf({ nope: 1 }), /not a loadtest/, "stagesOf rejects foreign JSON");
throws(() => mergeFiles([{ stages: [a] }, { stages: [a, b] }], 1), /different numbers of stages/, "mergeFiles needs the same stages");
eq(parsePlaylist("#EXTM3U\n#EXT-X-TARGETDURATION:4\n#EXTINF:4,\nseg1.ts\nseg2.ts\n", "http://h/hls/live.m3u8"), { segs: ["http://h/hls/seg1.ts", "http://h/hls/seg2.ts"], target: 4 }, "parsePlaylist (unchanged behaviour)");

// ---- the tool as a process
const run = (args) => new Promise((res) => { const c = spawn(process.execPath, [TOOL, ...args], { stdio: ["ignore", "pipe", "pipe"] }); let out = "", err = ""; c.stdout.on("data", (d) => (out += d)); c.stderr.on("data", (d) => (err += d)); c.on("exit", (code) => res({ code, out, err })); });
let npStatus = 200;
const srv = http.createServer((req, res) => {
  if (req.url === "/hls/live.m3u8") res.writeHead(200).end("#EXTM3U\n#EXT-X-TARGETDURATION:2\n#EXTINF:2,\ns1.ts\n#EXTINF:2,\ns2.ts\n");
  else if (req.url.startsWith("/hls/s")) res.writeHead(200).end(Buffer.alloc(2000));
  else if (req.url === "/api/now-playing") res.writeHead(npStatus, { "content-type": "application/json" }).end("{}");
  else res.writeHead(404).end();
});
await new Promise((r) => srv.listen(0, "127.0.0.1", r)); const base = `http://127.0.0.1:${srv.address().port}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "lt-test-"));
try {
  let r = await run(["--help"]); ok(r.code === 0 && /--steps/.test(r.out) && /--merge/.test(r.out) && /exit code/.test(r.out), "--help exits 0 and documents --steps, --merge and the exit code");
  r = await run([]); ok(r.code === 2 && /--base/.test(r.err), "no --base: exit 2");
  r = await run(["--base", base, "--listeners", "5", "--ramp", "0", "--duration", "3", "--np-interval", "1", "--json"]);
  let j = r.code === 0 ? JSON.parse(r.out) : null;
  ok(r.code === 0 && j && j.pass === true && j.failed === 0 && j.saturated === false && j.listeners === 5 && j.byKind.playlist.requests > 0 && j.byKind.segment.requests > 0 && j.byKind["now-playing"].requests > 0, "healthy server: exit 0, JSON stage report", r.out.slice(0, 300) + r.err);
  fs.writeFileSync(path.join(tmp, "a.json"), r.out);
  npStatus = 500;
  r = await run(["--base", base, "--listeners", "5", "--ramp", "0", "--duration", "3", "--np-interval", "1", "--json"]);
  j = r.out ? JSON.parse(r.out) : null;
  ok(r.code === 1 && j && j.pass === false && j.errorRatePct > 1 && /failed/.test(j.verdict.reasons.join()), "now-playing answering 500: failure rate above 1% gives exit 1", r.code + " " + (j && j.errorRatePct));
  r = await run(["--base", base, "--listeners", "5", "--ramp", "0", "--duration", "3", "--np-interval", "1", "--max-error-rate", "100", "--json"]);
  ok(r.code === 0, "same server, --max-error-rate 100: exit 0");
  npStatus = 200;
  r = await run(["--base", base, "--steps", "3,6", "--ramp", "0", "--duration", "2", "--pause", "0", "--np-interval", "1", "--json"]);
  j = r.code === 0 ? JSON.parse(r.out) : null;
  ok(r.code === 0 && j && Array.isArray(j.stages) && j.stages.length === 2 && j.stages[0].listeners === 3 && j.stages[1].listeners === 6 && j.pass === true, "--steps 3,6 runs two stages and reports both", r.out.slice(0, 200) + r.err);
  fs.writeFileSync(path.join(tmp, "s1.json"), r.out);
  r = await run(["--base", base, "--steps", "3", "--ramp", "0", "--duration", "2", "--np-interval", "1"]);
  ok(r.code === 0 && /stage verdict: PASS/.test(r.out) && /RESULT: PASS/.test(r.out) && /does NOT prove|NOT a CDN/.test(r.out), "text mode prints verdict and the limits notice");
  // --merge
  r = await run(["--merge", path.join(tmp, "a.json"), path.join(tmp, "a.json"), "--json"]); j = r.code === 0 ? JSON.parse(r.out) : null;
  ok(r.code === 0 && j && j.listeners === 10 && j.instances === 2, "--merge of two reports: listeners and instances add up", r.out.slice(0, 200) + r.err);
  r = await run(["--merge", path.join(tmp, "s1.json"), path.join(tmp, "s1.json")]);
  ok(r.code === 0 && /6 listeners|12 listeners/.test(r.out) && /RESULT: PASS/.test(r.out), "--merge of two multi-stage reports works in text mode");
  const sat = JSON.parse(fs.readFileSync(path.join(tmp, "a.json"), "utf8")); sat.saturated = true; sat.generatorEventLoopLagMs.max = 900; fs.writeFileSync(path.join(tmp, "sat.json"), JSON.stringify(sat));
  r = await run(["--merge", path.join(tmp, "a.json"), path.join(tmp, "sat.json")]);
  ok(r.code === 1 && /saturated/.test(r.out) && /RESULT: FAIL/.test(r.out), "--merge with one saturated instance: exit 1");
  const bad = JSON.parse(fs.readFileSync(path.join(tmp, "a.json"), "utf8")); bad.failed = 500; bad.totalRequests = 1000; bad.errorRatePct = 50; bad.byKind.playlist.ok = 500; bad.byKind.playlist.non2xx = 500; fs.writeFileSync(path.join(tmp, "bad.json"), JSON.stringify(bad));
  r = await run(["--merge", path.join(tmp, "a.json"), path.join(tmp, "bad.json")]);
  ok(r.code === 1, "--merge with one failing instance (merged rate above 1%): exit 1");
  r = await run(["--merge", path.join(tmp, "missing.json")]); ok(r.code === 2 && /cannot read/.test(r.err), "--merge with a missing file: exit 2");
  fs.writeFileSync(path.join(tmp, "x.json"), "{\"a\":1}"); r = await run(["--merge", path.join(tmp, "x.json")]); ok(r.code === 2 && /not a loadtest/.test(r.err), "--merge with a foreign file: exit 2");
} finally { srv.close(); fs.rmSync(tmp, { recursive: true, force: true }); }
console.log(fails ? `\n${fails} FAILED` : "\nLOADTEST OK");
process.exit(fails ? 1 : 0);
