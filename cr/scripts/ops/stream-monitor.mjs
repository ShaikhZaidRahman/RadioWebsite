#!/usr/bin/env node
// Stream monitor: is the Icecast stream reachable, and is it producing sound? One-shot, for cron / a systemd timer.
// Usage: node scripts/ops/stream-monitor.mjs <stream-url> [--seconds 15] [--silence-db -50] [--silence-sec 5]
//          [--webhook <url>] [--webhook-on-ok] [--json]
// Exit codes:  0 OK  |  1 SILENT (silence of at least --silence-sec inside the sample)  |  2 usage error or ffmpeg missing
//              3 UNAVAILABLE (HTTP error, no audio data, connection lost or stream ended early, timeout)
// Webhook: POSTs JSON {status, exit_code, text, url, detail, silence, checked_at, host} on every non-OK result (also on OK with
//   --webhook-on-ok). The URL may come from the CR_MONITOR_WEBHOOK environment variable instead (keeps a token out of `ps`).
//   A failed webhook is reported on stderr and does NOT change the exit code (the exit code is always the stream status).
// Needs: Node 22+, ffmpeg on PATH. Reads the stream as one listener for --seconds. Nothing is installed or stored.
import { spawn } from "node:child_process";
import os from "node:os";

export const EXIT = { OK: 0, SILENT: 1, USAGE: 2, UNAVAILABLE: 3 };

const maskUrl = (u) => String(u).replace(/\/\/[^@/]*@/, "//***@");
const originOnly = (u) => { try { return new URL(u).origin; } catch { return "(invalid url)"; } };

/** HTTP-level availability: status 200, an audio-ish content type, and at least one byte of body within the timeout. */
export async function probeHttp(url, timeoutMs = 8000) {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    // fetch() refuses a URL with user:password@, so move the credentials into an Authorization header.
    const u = new URL(url); const headers = { "Icy-MetaData": "0" };
    if (u.username || u.password) { headers.authorization = "Basic " + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString("base64"); u.username = ""; u.password = ""; }
    const res = await fetch(u, { signal: ac.signal, headers });
    if (res.status !== 200) { await res.body?.cancel().catch(() => {}); return { ok: false, detail: `HTTP ${res.status} from the stream server` }; }
    const type = (res.headers.get("content-type") || "").toLowerCase();
    if (!/^(audio\/|application\/ogg|application\/vnd\.apple\.mpegurl|application\/x-mpegurl)/.test(type)) {
      await res.body?.cancel().catch(() => {});
      return { ok: false, detail: `not an audio stream (content-type '${type || "none"}')` };
    }
    const reader = res.body.getReader();
    const first = await reader.read();
    await reader.cancel().catch(() => {});
    if (first.done || !first.value?.length) return { ok: false, detail: "connected but no audio data arrived" };
    return { ok: true, type };
  } catch (e) {
    return { ok: false, detail: ac.signal.aborted ? `no response within ${timeoutMs / 1000}s` : `cannot connect (${e.cause?.code || e.cause?.errors?.[0]?.code || e.message})` };
  } finally { clearTimeout(timer); }
}

/** Decodes `seconds` of the stream with ffmpeg silencedetect. Resolves {decoded, silence:[{start,end,duration}], ffmpegCode, timedOut}. */
export function detectSilence(url, { seconds, db, minSec }) {
  return new Promise((resolve, reject) => {
    const args = ["-hide_banner", "-nostdin", "-nostats", "-loglevel", "info", "-progress", "pipe:1", "-rw_timeout", "10000000", "-t", String(seconds), "-i", url,
      "-vn", "-af", `silencedetect=noise=${db}dB:d=${minSec}`, "-f", "null", "-"];
    const ff = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    let err = "", out = "", timedOut = false;
    const killer = setTimeout(() => { timedOut = true; ff.kill("SIGKILL"); }, (seconds + 20) * 1000);
    ff.stdout.on("data", (d) => { out += d; if (out.length > 1e6) out = out.slice(-1e5); });
    ff.stderr.on("data", (d) => { err += d; if (err.length > 1e6) err = err.slice(-1e5); });
    ff.on("error", (e) => { clearTimeout(killer); reject(e); });
    ff.on("close", (code) => {
      clearTimeout(killer);
      const silence = [];
      for (const m of err.matchAll(/silence_start: (-?[\d.]+)|silence_end: ([\d.]+) \| silence_duration: ([\d.]+)/g)) {
        if (m[1] !== undefined) silence.push({ start: Math.max(0, Number(m[1])), end: null, duration: null });
        else { const s = silence[silence.length - 1]; if (s) { s.end = Number(m[2]); s.duration = Number(m[3]); } }
      }
      const outTimes = [...out.matchAll(/out_time_us=(\d+)/g)];
      const decoded = outTimes.length ? Number(outTimes[outTimes.length - 1][1]) / 1e6 : 0;
      resolve({ decoded, silence, ffmpegCode: code, timedOut, stderrTail: err.trim().split("\n").slice(-3).join(" | ") });
    });
  });
}

export async function checkStream(url, { seconds = 15, db = -50, minSec = 5 } = {}) {
  const http = await probeHttp(url);
  if (!http.ok) return { status: "UNAVAILABLE", exit: EXIT.UNAVAILABLE, detail: http.detail, silence: [] };
  let r;
  try { r = await detectSilence(url, { seconds, db, minSec }); }
  catch (e) { return { status: "ERROR", exit: EXIT.USAGE, detail: e.code === "ENOENT" ? "ffmpeg not found on PATH" : `ffmpeg failed to start: ${e.message}`, silence: [] }; }
  if (r.timedOut) return { status: "UNAVAILABLE", exit: EXIT.UNAVAILABLE, detail: `stream stalled (no result within ${seconds + 20}s)`, silence: r.silence };
  if (r.decoded < seconds * 0.5) return { status: "UNAVAILABLE", exit: EXIT.UNAVAILABLE, detail: `stream ended or dropped after ${r.decoded.toFixed(1)}s of ${seconds}s${r.stderrTail ? ` (${r.stderrTail})` : ""}`, silence: r.silence };
  if (r.silence.length) {
    const s = r.silence[0];
    const tail = s.end === null ? "continuing to the end of the sample" : `${s.duration.toFixed(1)}s long`;
    return { status: "SILENT", exit: EXIT.SILENT, detail: `silence below ${db} dB from ${s.start.toFixed(1)}s, ${tail} (threshold ${minSec}s)`, silence: r.silence, decoded: r.decoded };
  }
  return { status: "OK", exit: EXIT.OK, detail: `stream reachable, ${r.decoded.toFixed(1)}s decoded, no silence of ${minSec}s or more below ${db} dB`, silence: [], decoded: r.decoded };
}

// Never returns fetch's own message: for a URL with user:password@ (or one it cannot parse) that message quotes the whole URL.
function webhookError(e) {
  const code = e.cause?.code || e.cause?.errors?.[0]?.code;
  if (code) return code;
  return /credentials/i.test(e.message) ? "a URL with user:password@ is not supported" : "request could not be sent";
}

export async function sendWebhook(hook, payload) {
  for (let attempt = 1; attempt <= 2; attempt++) {
    const ac = new AbortController(); const t = setTimeout(() => ac.abort(), 10000);
    try {
      const res = await fetch(hook, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload), signal: ac.signal });
      await res.body?.cancel().catch(() => {});
      if (res.ok) return { ok: true };
      if (attempt === 2) return { ok: false, detail: `HTTP ${res.status}` };
    } catch (e) { if (attempt === 2) return { ok: false, detail: ac.signal.aborted ? "timeout" : webhookError(e) }; }
    finally { clearTimeout(t); }
    await new Promise((r) => setTimeout(r, 2000));
  }
}

async function main() {
  const a = process.argv.slice(2);
  const flag = (k) => a.includes(`--${k}`);
  const opt = (k, d) => { const i = a.indexOf(`--${k}`); return i >= 0 ? a[i + 1] : d; };
  const valueFlags = new Set(["--seconds", "--silence-db", "--silence-sec", "--webhook"]);
  const positional = a.filter((x, i) => !x.startsWith("--") && !valueFlags.has(a[i - 1]));
  const usage = (m) => { console.error(`${m}\nusage: node scripts/ops/stream-monitor.mjs <stream-url> [--seconds 15] [--silence-db -50] [--silence-sec 5] [--webhook URL] [--webhook-on-ok] [--json]`); process.exit(EXIT.USAGE); };
  const url = positional[0];
  if (!url || positional.length > 1) usage("exactly one stream URL is required");
  if (!/^https?:\/\//i.test(url)) usage("the stream URL must start with http:// or https://");
  const seconds = Number(opt("seconds", "15")), db = Number(opt("silence-db", "-50")), minSec = Number(opt("silence-sec", "5"));
  if (!(seconds >= 2 && seconds <= 600)) usage("--seconds must be between 2 and 600");
  if (!(db <= -10 && db >= -90)) usage("--silence-db must be between -90 and -10");
  if (!(minSec >= 0.5 && minSec <= 300)) usage("--silence-sec must be between 0.5 and 300");
  if (minSec >= seconds) usage("--silence-sec must be shorter than --seconds, otherwise silence can never be detected");
  const hook = (opt("webhook", "") || process.env.CR_MONITOR_WEBHOOK || "").trim();
  if (hook && !/^https?:\/\//i.test(hook)) usage("the webhook must be an http(s) URL");

  const res = await checkStream(url, { seconds, db, minSec });
  const checked_at = new Date().toISOString();
  const line = `${checked_at} ${res.status} ${maskUrl(url)}: ${res.detail}`;
  if (flag("json")) console.log(JSON.stringify({ status: res.status, exit_code: res.exit, url: maskUrl(url), detail: res.detail, silence: res.silence, checked_at }));
  else console.log(line);
  if (hook && (res.exit !== EXIT.OK || flag("webhook-on-ok"))) {
    const w = await sendWebhook(hook, { status: res.status, exit_code: res.exit, text: `Stream monitor ${res.status}: ${maskUrl(url)} - ${res.detail}`, url: maskUrl(url), detail: res.detail, silence: res.silence, checked_at, host: os.hostname() });
    if (!w.ok) console.error(`WEBHOOK FAILED (${originOnly(hook)}): ${w.detail}. The stream status exit code is unchanged.`);
  }
  process.exit(res.exit);
}

if (import.meta.url === new URL(process.argv[1] ?? "", "file:").href || process.argv[1]?.endsWith("stream-monitor.mjs")) main();
