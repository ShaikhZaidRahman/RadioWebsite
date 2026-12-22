// Shared helpers for the one-shot monitoring scripts (host-check, site-check, cdn-spend, scheduled-backup).
// Same exit codes and webhook style as stream-monitor.mjs: 0 OK | 1 breached | 2 usage | 3 could not measure.
// The webhook sender is stream-monitor's own sendWebhook (one retry, URL never printed, a failed webhook never changes the exit code).
import os from "node:os";
import { sendWebhook } from "./stream-monitor.mjs";

export const EXIT = { OK: 0, BREACHED: 1, USAGE: 2, COULD_NOT_MEASURE: 3 };
export class Usage extends Error {}

export const maskUrl = (u) => String(u).replace(/\/\/[^@/]*@/, "//***@");
export const originOnly = (u) => { try { return new URL(u).origin; } catch { return "(invalid url)"; } };

/** spec: { name: "value" | "flag" | "multi" }. Positional arguments are returned in `_`. Unknown option -> Usage. */
export function parseCli(argv, spec) {
  const out = { _: [] };
  for (const [k, t] of Object.entries(spec)) if (t === "multi") out[k] = [];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) { out._.push(a); continue; }
    const k = a.slice(2);
    const t = spec[k];
    if (!t) throw new Usage(`unknown option --${k}`);
    if (t === "flag") { out[k] = true; continue; }
    const v = argv[++i];
    if (v === undefined || (v.startsWith("--") && v.length > 2)) throw new Usage(`--${k} needs a value`);
    if (t === "multi") out[k].push(v); else out[k] = v;
  }
  return out;
}

/** A finite number within [min, max] or Usage. */
export function num(name, v, min, max) {
  const n = Number(v);
  if (v === "" || v === undefined || !Number.isFinite(n) || n < min || n > max) throw new Usage(`--${name} must be a number between ${min} and ${max}`);
  return n;
}

export function webhookUrl(opts) {
  const hook = (opts.webhook || process.env.CR_MONITOR_WEBHOOK || "").trim();
  if (hook && !/^https?:\/\//i.test(hook)) throw new Usage("the webhook must be an http(s) URL");
  return hook;
}

/**
 * Prints the result and sends the webhook (non-OK always, OK only with --webhook-on-ok). Returns nothing: the caller exits with res.exit.
 * res: { tool, status, exit, detail, findings?: [...], extra?: {} }
 */
export async function emit(res, opts, hook) {
  const checked_at = new Date().toISOString();
  const line = `${checked_at} ${res.status} ${res.tool}: ${res.detail}`;
  if (opts.json) console.log(JSON.stringify({ tool: res.tool, status: res.status, exit_code: res.exit, detail: res.detail, findings: res.findings ?? [], ...(res.extra ?? {}), checked_at }));
  else { console.log(line); for (const f of res.findings ?? []) console.log(`  - ${f}`); }
  if (hook && (res.exit !== EXIT.OK || opts["webhook-on-ok"])) {
    const w = await sendWebhook(hook, { status: res.status, exit_code: res.exit, text: `${res.tool} ${res.status}: ${res.detail}`, tool: res.tool, detail: res.detail, findings: res.findings ?? [], ...(res.extra ?? {}), checked_at, host: os.hostname() });
    if (!w.ok) console.error(`WEBHOOK FAILED (${originOnly(hook)}): ${w.detail}. The ${res.tool} exit code is unchanged.`);
  }
}

/** Standard wrapper: usage errors -> exit 2 with the usage text; anything unexpected -> exit 3 (could not measure). */
export async function runMain(usageText, fn) {
  try { await fn(); }
  catch (e) {
    if (e instanceof Usage) { console.error(`${e.message}\n${usageText}`); process.exit(EXIT.USAGE); }
    console.error(`could not measure: ${maskUrl(e?.message ?? e)}`);
    process.exit(EXIT.COULD_NOT_MEASURE);
  }
}
