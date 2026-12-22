#!/usr/bin/env node
// Availability check for the public website and the Control Room (or any HTTP(S) address). One-shot, for cron / a systemd timer.
// Usage: node scripts/ops/site-check.mjs --url NAME=URL [--url NAME=URL ...] [--urls-file FILE] [--contains NAME=TEXT ...]
//          [--expect-status 200] [--timeout 10] [--slow-ms 5000] [--retries 1] [--retry-delay-ms 2000] [--webhook URL] [--webhook-on-ok] [--json]
//   --url           a target as NAME=URL (or just URL; the name is then the host). Typical: site=https://radio.example/ and
//                   control-room=https://cr.example/api/health  (the health route answers without signing in). Repeatable.
//   --urls-file     a file with one NAME=URL per line (# starts a comment)
//   --contains      NAME=TEXT: the first 1 MB of the body must contain TEXT (catches a 200 error page or a blank page)
//   --expect-status the HTTP status that counts as up (default 200; redirects are followed, up to 5)
//   --slow-ms       answering later than this counts as a breach, even with the right status (default 5000)
//   --retries       extra attempts after a failure before it counts (default 1, so 2 tries, to ignore one network blip)
// Exit codes: 0 every target is up | 1 at least one target is down, wrong, or slower than --slow-ms | 2 usage error
//             3 could not measure (the --urls-file cannot be read, an unexpected error)
// A refused connection, a timeout or a bad certificate is a DOWN target (exit 1), because that is what a visitor sees. If the machine
// running this check has no network, every target looks down: run it from somewhere other than the server it watches.
// Webhook: same style as stream-monitor.mjs. URLs are printed masked (//***@host); credentials in a URL are sent as a Basic header.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXIT, Usage, emit, maskUrl, num, parseCli, runMain, webhookUrl } from "./ops-common.mjs";

const USAGE = "usage: node scripts/ops/site-check.mjs --url NAME=URL [--url NAME=URL ...] [--urls-file FILE] [--contains NAME=TEXT ...] [--expect-status 200] [--timeout 10] [--slow-ms 5000] [--retries 1] [--retry-delay-ms 2000] [--webhook URL] [--webhook-on-ok] [--json]";
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function parseTarget(s) {
  const m = /^([A-Za-z0-9_.-]{1,40})=(https?:\/\/.+)$/.exec(s);
  if (m) return { name: m[1], url: m[2] };
  if (/^https?:\/\//i.test(s)) { try { return { name: new URL(s).host, url: s }; } catch { /* fall through */ } }
  throw new Usage(`a target must be NAME=URL or an http(s) URL: ${maskUrl(s).slice(0, 80)}`);
}

async function once(t, { timeoutMs, expectStatus, contains }) {
  const ac = new AbortController(); const timer = setTimeout(() => ac.abort(), timeoutMs); const t0 = Date.now();
  try {
    const u = new URL(t.url); const headers = { "user-agent": "cr-site-check/1", accept: "*/*" };
    if (u.username || u.password) { headers.authorization = "Basic " + Buffer.from(`${decodeURIComponent(u.username)}:${decodeURIComponent(u.password)}`).toString("base64"); u.username = ""; u.password = ""; }
    const res = await fetch(u, { signal: ac.signal, headers, redirect: "follow" });
    let body = "";
    if (contains) {
      const reader = res.body.getReader(); const dec = new TextDecoder(); let n = 0;
      for (;;) { const c = await reader.read(); if (c.done) break; body += dec.decode(c.value, { stream: true }); n += c.value.length; if (n > 1048576) { await reader.cancel().catch(() => {}); break; } }
    } else await res.body?.cancel().catch(() => {});
    const ms = Date.now() - t0;
    if (res.status !== expectStatus) return { ok: false, ms, detail: `HTTP ${res.status} (expected ${expectStatus})` };
    if (contains && !body.includes(contains)) return { ok: false, ms, detail: `answered ${res.status} but the page does not contain the expected text` };
    return { ok: true, ms, status: res.status };
  } catch (e) {
    const code = e.cause?.code || e.cause?.errors?.[0]?.code;
    return { ok: false, ms: Date.now() - t0, detail: ac.signal.aborted ? `no answer within ${timeoutMs / 1000}s` : `cannot connect (${code || e.cause?.message || "request failed"})` };
  } finally { clearTimeout(timer); }
}

export async function checkTarget(t, o) {
  let r;
  for (let attempt = 0; attempt <= o.retries; attempt++) {
    r = await once(t, o);
    if (r.ok) break;
    if (attempt < o.retries) await sleep(o.retryDelayMs);
  }
  if (r.ok && r.ms > o.slowMs) return { ...t, ok: false, ms: r.ms, detail: `answered in ${r.ms} ms, slower than ${o.slowMs} ms` };
  return { ...t, ...r };
}

async function main() {
  const a = parseCli(process.argv.slice(2), { url: "multi", "urls-file": "value", contains: "multi", "expect-status": "value", timeout: "value", "slow-ms": "value", retries: "value", "retry-delay-ms": "value", webhook: "value", "webhook-on-ok": "flag", json: "flag", help: "flag" });
  if (a.help) { console.log(USAGE); process.exit(0); }
  if (a._.length) throw new Usage("targets are given with --url");
  const targets = a.url.map(parseTarget);
  if (a["urls-file"]) {
    const text = fs.readFileSync(a["urls-file"], "utf8"); // unreadable -> exit 3 (could not measure)
    for (const line of text.split("\n")) { const l = line.replace(/#.*$/, "").trim(); if (l) targets.push(parseTarget(l)); }
  }
  if (!targets.length) throw new Usage("at least one --url is required");
  if (new Set(targets.map((t) => t.name)).size !== targets.length) throw new Usage("two targets have the same name");
  const containsBy = {};
  for (const c of a.contains) {
    const i = c.indexOf("="); if (i < 1 || i === c.length - 1) throw new Usage("--contains must be NAME=TEXT");
    const n = c.slice(0, i); if (!targets.some((t) => t.name === n)) throw new Usage(`--contains names an unknown target: ${n}`);
    containsBy[n] = c.slice(i + 1);
  }
  const o = { expectStatus: num("expect-status", a["expect-status"] ?? "200", 100, 599), timeoutMs: num("timeout", a.timeout ?? "10", 1, 120) * 1000,
    slowMs: num("slow-ms", a["slow-ms"] ?? "5000", 1, 600000), retries: num("retries", a.retries ?? "1", 0, 5), retryDelayMs: num("retry-delay-ms", a["retry-delay-ms"] ?? "2000", 0, 60000) };
  const hook = webhookUrl(a);
  const results = await Promise.all(targets.map((t) => checkTarget(t, { ...o, contains: containsBy[t.name] })));
  const down = results.filter((r) => !r.ok);
  const res = down.length
    ? { tool: "site-check", status: "DOWN", exit: EXIT.BREACHED, detail: `${down.length} of ${results.length} target(s) failed`, findings: down.map((r) => `${r.name} (${maskUrl(r.url)}): ${r.detail}`), extra: { results: results.map((r) => ({ name: r.name, ok: r.ok, ms: r.ms })) } }
    : { tool: "site-check", status: "OK", exit: EXIT.OK, detail: results.map((r) => `${r.name} ${r.ms} ms`).join(", "), extra: { results: results.map((r) => ({ name: r.name, ok: r.ok, ms: r.ms })) } };
  await emit(res, a, hook);
  process.exit(res.exit);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) runMain(USAGE, main);
