#!/usr/bin/env node
// Simulated-listener load test: N "listeners" that behave like an HLS player (poll the live playlist, fetch each new segment once)
// plus the website's now-playing API, against any base URL. Prints request counts, errors, latency percentiles and bytes.
//
// NOT a CDN test, NOT an AzuraCast test and NOT audio decoding: it measures how the server(s) you point it at answer playlist, segment and
// now-playing requests under N concurrent pollers. A laptop-sized generator saturates long before a real audience does; the report shows the
// generator's own event-loop lag and the run FAILS (exit 1) when the lag says the numbers cannot be trusted. Run several instances (on several
// machines) and merge their --json reports with --merge. Run with --help for the options.
import { performance } from "node:perf_hooks";
import fs from "node:fs";
import { pathToFileURL } from "node:url";

/** Generator event-loop lag (ms) above which a stage is "saturated": the latencies measure the generator, not the server. */
export const SATURATED_LAG_MS = 250;
export const DEFAULT_STEPS_HINT = "1000,5000,10000,15000,18000";

export const HELP = `Simulated-listener load test (HLS playlist + segments + /api/now-playing). NOT a CDN, AzuraCast or audio test.

usage:
  node scripts/loadtest.mjs --base URL [options]            run one stage, or several with --steps
  node scripts/loadtest.mjs --merge a.json b.json ...       merge the --json reports of several instances (several machines)
  node scripts/loadtest.mjs --help

options:
  --base URL            origin to test (required unless --merge/--help)
  --hls PATH|URL        live .m3u8 (default /hls/live.m3u8); "none" skips HLS
  --now-playing PATH    JSON endpoint each listener also polls (default /api/now-playing); "none" skips it
  --np-interval SEC     how often each listener polls now-playing (default 10)
  --listeners N         concurrent listeners per instance, 1-20000 (default 50)
  --steps A,B,C         run these listener counts one after the other (for example ${DEFAULT_STEPS_HINT}); replaces --listeners
  --ramp SEC            spread each stage's starts over this time (default 5)
  --duration SEC        how long each stage runs after its ramp starts (default 30)
  --pause SEC           rest between stages (default 3)
  --timeout SEC         per-request timeout (default 5)
  --max-error-rate PCT  fail above this share of failed requests (default 1)
  --json                machine-readable report only (the input of --merge)
  --help                this text

exit code: 0 = every stage had at most --max-error-rate failures AND the generator was not saturated;
           1 = some stage failed the error limit or the generator was saturated (event-loop lag max over ${SATURATED_LAG_MS} ms);
           2 = bad usage.
One Node process cannot generate a real 15,000-listener load on a small machine: a saturated run exits 1 on purpose. Use several instances
and --merge. A run of reduced stages does NOT prove that 15,000 listeners work.`;

const BOOLEAN_FLAGS = new Set(["json", "help", "merge"]);
/** --key value, --flag, and (after --merge) positional file names. */
export function parseArgs(argv) {
  const o = {}, rest = [];
  for (let i = 0; i < argv.length; i++) {
    const t = argv[i];
    if (!t.startsWith("--")) { rest.push(t); continue; }
    const k = t.slice(2);
    if (BOOLEAN_FLAGS.has(k)) { o[k] = true; continue; }
    o[k] = argv[i + 1] !== undefined && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  o._ = rest;
  return o;
}
class UsageError extends Error {}
const numOpt = (args, k, d, min, max) => { const v = args[k] === undefined ? d : Number(args[k]); if (!Number.isFinite(v) || v < min || v > max) throw new UsageError(`--${k} must be a number from ${min} to ${max}`); return v; };
/** "1000,5000" -> [1000, 5000]. Whole numbers 1-20000, at most 20 stages. */
export function parseSteps(text) {
  const parts = String(text).split(",").map((s) => s.trim());
  if (parts.length < 1 || parts.length > 20 || parts.some((p) => !/^\d+$/.test(p) || Number(p) < 1 || Number(p) > 20000)) throw new UsageError("--steps must be a comma-separated list of 1 to 20 whole numbers from 1 to 20000, for example " + DEFAULT_STEPS_HINT);
  return parts.map(Number);
}
export function buildConfig(args) {
  if (!args.base || args.base === true) throw new UsageError("--base http://host:port is required (see --help)");
  const steps = args.steps === undefined ? null : parseSteps(args.steps === true ? "" : args.steps);
  return {
    base: String(args.base).replace(/\/+$/, ""), hls: args.hls === undefined ? "/hls/live.m3u8" : String(args.hls), np: args["now-playing"] === undefined ? "/api/now-playing" : String(args["now-playing"]),
    npInterval: numOpt(args, "np-interval", 10, 1, 3600), listeners: numOpt(args, "listeners", 50, 1, 20000), steps, ramp: numOpt(args, "ramp", 5, 0, 600), duration: numOpt(args, "duration", 30, 1, 86400),
    pause: numOpt(args, "pause", 3, 0, 600), timeout: numOpt(args, "timeout", 5, 1, 120), maxErr: numOpt(args, "max-error-rate", 1, 0, 100), json: !!args.json,
  };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const abs = (cfg, p) => (/^https?:\/\//.test(p) ? p : cfg.base + (p.startsWith("/") ? p : "/" + p));

// Latency histogram: bucket i holds latencies in (1.2^(i-1), 1.2^i] ms. Merged reports use it, so merged percentiles are accurate to about 20 %.
const GROWTH = 1.2;
export const bucketOf = (ms) => (ms <= 1 ? 0 : Math.ceil(Math.log(ms) / Math.log(GROWTH) - 1e-9));
const bucketTop = (i) => Math.round(GROWTH ** i * 10) / 10;
export function pctFromHist(hist, p) {
  const keys = Object.keys(hist).map(Number).sort((a, b) => a - b); const total = keys.reduce((a, k) => a + hist[k], 0);
  if (!total) return null; const need = Math.ceil((p / 100) * total); let acc = 0;
  for (const k of keys) { acc += hist[k]; if (acc >= need) return bucketTop(k); }
  return bucketTop(keys[keys.length - 1]);
}
const pct = (a, p) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); return Math.round(s[Math.min(s.length - 1, Math.ceil((p / 100) * s.length) - 1)] * 10) / 10; };

/** Parses a media playlist: segment URIs in order and the target duration (seconds). */
export function parsePlaylist(text, playlistUrl) {
  const lines = text.split(/\r?\n/); const segs = []; let target = 2;
  for (const l of lines) { const m = /^#EXT-X-TARGETDURATION:(\d+)/.exec(l); if (m) target = Number(m[1]); }
  for (const l of lines) { if (l && !l.startsWith("#")) segs.push(new URL(l.trim(), playlistUrl).href); }
  return { segs, target };
}

/** Pass/fail of one stage report: more than maxErr % failed requests, or a saturated generator. */
export function verdict(rep, maxErr) {
  const reasons = [];
  if (rep.errorRatePct > maxErr) reasons.push(`${rep.errorRatePct}% of requests failed (limit ${maxErr}%)`);
  if (rep.saturated) reasons.push(`load generator saturated (event-loop lag max ${rep.generatorEventLoopLagMs.max} ms, limit ${SATURATED_LAG_MS} ms): latencies are not trustworthy`);
  return { pass: reasons.length === 0, reasons };
}

async function runStage(cfg, listeners) {
  const stats = {}; // kind -> { n, ok, bytes, lat: [], hist: {}, status: {}, err: {} }
  const S = (k) => (stats[k] ??= { n: 0, ok: 0, bytes: 0, lat: [], hist: {}, status: {}, err: {} });
  let stop = false;
  const rec = (s, ms) => { s.lat.push(ms); const b = bucketOf(ms); s.hist[b] = (s.hist[b] || 0) + 1; };
  async function timed(kind, url, asText) {
    const s = S(kind), t0 = performance.now(); s.n++;
    const ac = new AbortController(), to = setTimeout(() => ac.abort(), cfg.timeout * 1000);
    try {
      const r = await fetch(url, { signal: ac.signal, headers: { "user-agent": "cr-loadtest/2" } });
      let body = null, len = 0;
      if (asText) { body = await r.text(); len = Buffer.byteLength(body); } else { len = (await r.arrayBuffer()).byteLength; }
      rec(s, performance.now() - t0); s.bytes += len; s.status[r.status] = (s.status[r.status] || 0) + 1;
      if (r.status >= 200 && r.status < 300) { s.ok++; return { ok: true, body }; }
      return { ok: false, status: r.status };
    } catch (e) {
      const why = e?.name === "AbortError" ? "timeout" : (e?.cause?.code || e?.cause?.errors?.[0]?.code || e?.code || e?.name || "error");
      s.err[why] = (s.err[why] || 0) + 1; rec(s, performance.now() - t0);
      return { ok: false };
    } finally { clearTimeout(to); }
  }
  async function listener(i) {
    await sleep(cfg.ramp ? (i / listeners) * cfg.ramp * 1000 : 0);
    const seen = new Set(); let nextNp = 0, started = false;
    const hlsUrl = cfg.hls === "none" ? null : abs(cfg, cfg.hls);
    while (!stop) {
      const loopStart = performance.now(); let wait = 1000;
      if (hlsUrl) {
        const p = await timed("playlist", hlsUrl, true);
        if (p.ok) {
          const { segs, target } = parsePlaylist(p.body, hlsUrl); wait = Math.max(500, (target * 1000) / 2);
          // A player joining a live stream starts near the live edge (last 3 segments), then fetches each new one once.
          const fresh = segs.filter((u) => !seen.has(u)), take = started ? fresh : fresh.slice(-3); started = true;
          for (const u of segs) seen.add(u);
          for (const u of take) { if (stop) break; await timed("segment", u, false); }
          if (seen.size > 200) for (const u of [...seen].slice(0, seen.size - 50)) seen.delete(u);
        }
      }
      if (cfg.np !== "none" && performance.now() >= nextNp) { nextNp = performance.now() + cfg.npInterval * 1000 * (0.8 + Math.random() * 0.4); await timed("now-playing", abs(cfg, cfg.np), true); }
      const spent = performance.now() - loopStart;
      await sleep(Math.max(50, wait - spent));
    }
  }
  let lagMax = 0, lagSum = 0, lagN = 0, last = performance.now();
  const lagTimer = setInterval(() => { const now = performance.now(), lag = Math.max(0, now - last - 100); last = now; lagMax = Math.max(lagMax, lag); lagSum += lag; lagN++; }, 100);
  const t0 = performance.now();
  const all = Array.from({ length: listeners }, (_, i) => listener(i));
  await sleep(cfg.duration * 1000); stop = true;
  await Promise.race([Promise.allSettled(all), sleep((cfg.timeout + 2) * 1000)]);
  clearInterval(lagTimer);
  const secs = (performance.now() - t0) / 1000;
  const rows = {}; let total = 0, bad = 0, bytes = 0;
  for (const [k, s] of Object.entries(stats)) {
    const errs = Object.values(s.err).reduce((a, b) => a + b, 0), non2xx = s.n - s.ok - errs;
    rows[k] = { requests: s.n, ok: s.ok, non2xx, networkErrors: errs, errorsByKind: s.err, statuses: s.status, p50ms: pct(s.lat, 50), p95ms: pct(s.lat, 95), p99ms: pct(s.lat, 99), maxMs: pct(s.lat, 100), bytes: s.bytes, latencyHistogram: s.hist };
    total += s.n; bad += s.n - s.ok; bytes += s.bytes;
  }
  const rate = total ? (bad / total) * 100 : 0;
  const lagMaxR = Math.round(lagMax);
  const rep = { target: cfg.base, instances: 1, listeners, durationSec: Math.round(secs), totalRequests: total, requestsPerSec: Math.round((total / secs) * 10) / 10, failed: bad, errorRatePct: Math.round(rate * 100) / 100,
    bytes, megabitsPerSec: Math.round(((bytes * 8) / 1e6 / secs) * 100) / 100, generatorEventLoopLagMs: { mean: lagN ? Math.round((lagSum / lagN) * 10) / 10 : 0, max: lagMaxR }, saturated: lagMax > SATURATED_LAG_MS, byKind: rows,
    notice: "NOT a CDN or AzuraCast test: this measures the origin you pointed it at with simulated pollers; no audio is decoded." };
  rep.verdict = verdict(rep, cfg.maxErr);
  return rep;
}

const addInto = (a, b) => { for (const [k, v] of Object.entries(b || {})) a[k] = (a[k] || 0) + v; return a; };
/** Merges stage reports made by several instances (same stage) into one. Counts add up; percentiles come from the merged histograms (about 20 % exact). */
export function mergeReports(list, maxErr = 1) {
  if (!list.length) throw new UsageError("nothing to merge");
  const durationSec = Math.max(...list.map((r) => r.durationSec)); const rows = {}; let total = 0, bad = 0, bytes = 0, lagW = 0, lagT = 0;
  for (const r of list) {
    total += r.totalRequests; bad += r.failed; bytes += r.bytes; lagW += r.generatorEventLoopLagMs.mean * r.durationSec; lagT += r.durationSec;
    for (const [k, v] of Object.entries(r.byKind)) {
      const m = (rows[k] ??= { requests: 0, ok: 0, non2xx: 0, networkErrors: 0, errorsByKind: {}, statuses: {}, maxMs: null, bytes: 0, latencyHistogram: {} });
      m.requests += v.requests; m.ok += v.ok; m.non2xx += v.non2xx; m.networkErrors += v.networkErrors; m.bytes += v.bytes; addInto(m.errorsByKind, v.errorsByKind); addInto(m.statuses, v.statuses); addInto(m.latencyHistogram, v.latencyHistogram);
      m.maxMs = m.maxMs === null ? v.maxMs : v.maxMs === null ? m.maxMs : Math.max(m.maxMs, v.maxMs);
    }
  }
  for (const m of Object.values(rows)) { m.p50ms = pctFromHist(m.latencyHistogram, 50); m.p95ms = pctFromHist(m.latencyHistogram, 95); m.p99ms = pctFromHist(m.latencyHistogram, 99); }
  const rate = total ? (bad / total) * 100 : 0, lagMax = Math.max(...list.map((r) => r.generatorEventLoopLagMs.max));
  const rep = { target: [...new Set(list.map((r) => r.target))].join(" + "), instances: list.reduce((a, r) => a + (r.instances || 1), 0), listeners: list.reduce((a, r) => a + r.listeners, 0), durationSec, totalRequests: total, requestsPerSec: Math.round((total / durationSec) * 10) / 10,
    failed: bad, errorRatePct: Math.round(rate * 100) / 100, bytes, megabitsPerSec: Math.round(((bytes * 8) / 1e6 / durationSec) * 100) / 100,
    generatorEventLoopLagMs: { mean: lagT ? Math.round((lagW / lagT) * 10) / 10 : 0, max: lagMax }, saturated: list.some((r) => r.saturated), byKind: rows,
    notice: "Merged from several generator instances; percentiles are estimated from merged histograms (about 20 % exact). " + list[0].notice };
  rep.verdict = verdict(rep, maxErr);
  return rep;
}
/** A file is one stage report ({listeners, ...}) or a multi-stage report ({stages: [...]}); returns an array of stage reports. */
export const stagesOf = (doc) => (Array.isArray(doc?.stages) ? doc.stages : doc && typeof doc.listeners === "number" ? [doc] : (() => { throw new UsageError("not a loadtest --json report"); })());
export function mergeFiles(docs, maxErr = 1) {
  const per = docs.map(stagesOf); const n = per[0].length;
  if (per.some((s) => s.length !== n)) throw new UsageError("the reports have different numbers of stages: run the instances with the same --steps");
  return Array.from({ length: n }, (_, i) => mergeReports(per.map((s) => s[i]), maxErr));
}

function printStage(rep, out) {
  const rows = rep.byKind;
  out(`\nstage: ${rep.listeners} listeners${rep.instances > 1 ? ` (${rep.instances} instances merged)` : ""} x ${rep.durationSec}s against ${rep.target}`);
  out(`requests ${rep.totalRequests} (${rep.requestsPerSec}/s), failed ${rep.failed} (${rep.errorRatePct}%), received ${(rep.bytes / 1e6).toFixed(1)} MB (${rep.megabitsPerSec} Mbit/s)`);
  out(`load generator event-loop lag: mean ${rep.generatorEventLoopLagMs.mean} ms, max ${rep.generatorEventLoopLagMs.max} ms${rep.saturated ? "   <-- generator is saturated; latencies are not trustworthy" : ""}`);
  out("kind          requests   fail   p50ms   p95ms   p99ms   maxms        MB");
  for (const [k, r] of Object.entries(rows)) out(`${k.padEnd(13)} ${String(r.requests).padStart(8)} ${String(r.requests - r.ok).padStart(6)} ${String(r.p50ms).padStart(7)} ${String(r.p95ms).padStart(7)} ${String(r.p99ms).padStart(7)} ${String(r.maxMs).padStart(7)} ${(r.bytes / 1e6).toFixed(2).padStart(9)}   status ${JSON.stringify(r.statuses)}${Object.keys(r.errorsByKind).length ? " errors " + JSON.stringify(r.errorsByKind) : ""}`);
  out(rep.verdict.pass ? "stage verdict: PASS" : "stage verdict: FAIL - " + rep.verdict.reasons.join("; "));
}
function printSummary(stages, out) {
  out("\nsummary (listeners, failed %, generator lag max ms, saturated, verdict):");
  for (const r of stages) out(`  ${String(r.listeners).padStart(6)}  ${String(r.errorRatePct).padStart(6)}%  ${String(r.generatorEventLoopLagMs.max).padStart(6)} ms  ${r.saturated ? "SATURATED" : "ok       "}  ${r.verdict.pass ? "PASS" : "FAIL"}`);
  out("A reduced-stage run does NOT prove that 15,000 listeners work. " + stages[0].notice);
}
function report(stages, cfgJson, maxErr) {
  const pass = stages.every((s) => s.verdict.pass);
  if (cfgJson) console.log(JSON.stringify(stages.length === 1 ? { ...stages[0], pass } : { stages, pass }, null, 2));
  else { for (const s of stages) printStage(s, console.log); if (stages.length > 1) printSummary(stages, console.log); else console.log(stages[0].notice); console.log(pass ? "\nRESULT: PASS" : `\nRESULT: FAIL (more than ${maxErr}% failed requests or generator saturated)`); }
  return pass;
}

export async function main(argv = process.argv.slice(2)) {
  let args;
  try {
    args = parseArgs(argv);
    if (args.help) { console.log(HELP); return 0; }
    if (args.merge) {
      if (!args._.length) throw new UsageError("--merge needs one or more --json report files");
      const docs = args._.map((f) => { try { return JSON.parse(fs.readFileSync(f, "utf8")); } catch (e) { throw new UsageError(`cannot read ${f}: ${e.message}`); } });
      const maxErr = numOpt(args, "max-error-rate", 1, 0, 100);
      return report(mergeFiles(docs, maxErr), !!args.json, maxErr) ? 0 : 1;
    }
    const cfg = buildConfig(args);
    const counts = cfg.steps ?? [cfg.listeners]; const stages = [];
    for (let i = 0; i < counts.length; i++) {
      if (i > 0 && cfg.pause) await sleep(cfg.pause * 1000);
      if (!cfg.json && counts.length > 1) console.log(`\n=== stage ${i + 1}/${counts.length}: ${counts[i]} listeners ===`);
      stages.push(await runStage(cfg, counts[i]));
    }
    return report(stages, cfg.json, cfg.maxErr) ? 0 : 1;
  } catch (e) {
    if (e instanceof UsageError) { console.error(e.message); console.error("run with --help for the options"); return 2; }
    throw e;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) main().then((c) => process.exit(c), (e) => { console.error(e); process.exit(1); });
