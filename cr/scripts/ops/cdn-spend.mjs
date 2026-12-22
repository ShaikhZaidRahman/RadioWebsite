#!/usr/bin/env node
// CDN spend check: reads a usage/billing EXPORT (CSV or JSON) from any provider and compares this month's total to a monthly budget.
// Provider-neutral on purpose: no provider API, no credentials, nothing is sent anywhere except the optional webhook.
// Usage: node scripts/ops/cdn-spend.mjs --file EXPORT.csv|.json --budget 50 [--alert-pct 80] [--month YYYY-MM] [--date-column NAME]
//          [--cost-column NAME] [--currency USD] [--max-stale-days 3] [--webhook URL] [--webhook-on-ok] [--json]
//   --file          the export: CSV with a header row (comma or semicolon), or JSON (an array of objects, or {data|items|rows|results: [...]})
//   --budget        the monthly budget, in the export's currency (a plain number)
//   --alert-pct     breach when spend reaches this percent of the budget (default 80: an early warning; 100 = only when over budget)
//   --month         the month to total, UTC, YYYY-MM (default: the current month)
//   --date-column   default: the first column named date, day, usage_date, period, time, timestamp or start_time (case-insensitive)
//   --cost-column   default: the first column named cost, amount, charge, spend, total or price
//   --max-stale-days  for the CURRENT month only: if the newest row is older than this, exit 3 (the export is not being refreshed, so the
//                   total cannot be trusted). 0 turns this off. Default 3.
// Exit codes: 0 under the alert level | 1 spend is at or above --alert-pct of the budget | 2 usage error
//             3 could not measure (file unreadable or not CSV/JSON, columns not found, a cost that is not a number, no rows for the month, stale export)
// Dates: the first 10 characters (YYYY-MM-DD) or an ISO timestamp are read as UTC days. Costs may carry a currency symbol or thousands separators.
// Negative rows (credits) are summed as they are. Real provider billing is NOT tried: this reads whatever file you give it.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { EXIT, Usage, emit, num, parseCli, runMain, webhookUrl } from "./ops-common.mjs";

const USAGE = "usage: node scripts/ops/cdn-spend.mjs --file EXPORT.csv|.json --budget 50 [--alert-pct 80] [--month YYYY-MM] [--date-column NAME] [--cost-column NAME] [--currency USD] [--max-stale-days 3] [--webhook URL] [--webhook-on-ok] [--json]";
class Unmeasurable extends Error {}

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, "");
  const first = text.split(/\r?\n/, 1)[0] || "";
  const delim = (first.match(/;/g) || []).length > (first.match(/,/g) || []).length ? ";" : ",";
  const rows = []; let row = [], cell = "", q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
    else if (c === '"' && cell === "") q = true;
    else if (c === delim) { row.push(cell); cell = ""; }
    else if (c === "\n" || c === "\r") { if (c === "\r" && text[i + 1] === "\n") i++; row.push(cell); cell = ""; if (row.some((x) => x.trim() !== "")) rows.push(row); row = []; }
    else cell += c;
  }
  if (q) throw new Unmeasurable("the CSV has an unclosed quote");
  row.push(cell); if (row.some((x) => x.trim() !== "")) rows.push(row);
  if (rows.length < 2) throw new Unmeasurable("the CSV has no data rows");
  const head = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ""])));
}

export function loadRows(file) {
  let text; try { text = fs.readFileSync(file, "utf8"); } catch (e) { throw new Unmeasurable(`cannot read ${file} (${e.code || e.message})`); }
  if (text.length > 50 * 1048576) throw new Unmeasurable("the export is larger than 50 MB");
  if (/^\s*[[{]/.test(text)) {
    let j; try { j = JSON.parse(text); } catch { throw new Unmeasurable("the file looks like JSON but does not parse"); }
    const rows = Array.isArray(j) ? j : ["data", "items", "rows", "results"].map((k) => j?.[k]).find(Array.isArray);
    if (!rows) throw new Unmeasurable("JSON must be an array of objects or an object with data / items / rows / results");
    if (rows.some((r) => !r || typeof r !== "object" || Array.isArray(r))) throw new Unmeasurable("every JSON row must be an object");
    return rows;
  }
  return parseCsv(text);
}

const DATE_NAMES = ["date", "day", "usage_date", "period", "time", "timestamp", "start_time"], COST_NAMES = ["cost", "amount", "charge", "spend", "total", "price"];
export function pickColumn(rows, wanted, names, what) {
  const keys = new Set(rows.flatMap((r) => Object.keys(r)));
  if (wanted) { const k = [...keys].find((x) => x.toLowerCase() === wanted.toLowerCase()); if (!k) throw new Unmeasurable(`no ${what} column named '${wanted}' (columns: ${[...keys].slice(0, 12).join(", ")})`); return k; }
  for (const n of names) { const k = [...keys].find((x) => x.trim().toLowerCase() === n); if (k) return k; }
  throw new Unmeasurable(`cannot find the ${what} column (looked for ${names.join(", ")}; use --${what}-column). Columns: ${[...keys].slice(0, 12).join(", ")}`);
}
export function parseCost(v) {
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let s = String(v ?? "").trim(); if (!s) return null;
  const neg = /^\(.*\)$/.test(s) || /^-/.test(s);
  s = s.replace(/[()\s$€£¥₹A-Za-z]/g, "").replace(/^-/, "");
  if (/^\d{1,3}(\.\d{3})+,\d+$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");      // 1.234,56
  else if (/^\d+,\d{1,2}$/.test(s)) s = s.replace(",", ".");                              // 12,5
  else s = s.replace(/,/g, "");                                                            // 1,234.56
  if (!/^\d+(\.\d+)?$/.test(s)) return null;
  return neg ? -Number(s) : Number(s);
}
export function parseDay(v) {
  if (v instanceof Date) v = v.toISOString();
  const s = String(v ?? "").trim();
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:$|[T ])/.exec(s);
  if (!m) { const t = /^\d{9,13}$/.test(s) ? new Date(Number(s) * (s.length > 10 ? 1 : 1000)) : null; return t && !isNaN(t) ? t.toISOString().slice(0, 10) : null; }
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  return d.getUTCFullYear() === +m[1] && d.getUTCMonth() === +m[2] - 1 && d.getUTCDate() === +m[3] ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

export function totalMonth(rows, { month, dateColumn, costColumn, now = new Date(), maxStaleDays = 3 }) {
  const dc = pickColumn(rows, dateColumn, DATE_NAMES, "date"), cc = pickColumn(rows, costColumn, COST_NAMES, "cost");
  let total = 0, n = 0, newest = null, noDate = 0;
  rows.forEach((r, i) => {
    const day = parseDay(r[dc]);
    if (!day) { noDate++; return; }
    if (!day.startsWith(month)) return;
    const c = parseCost(r[cc]);
    if (c === null) throw new Unmeasurable(`row ${i + 1}: cost '${String(r[cc]).slice(0, 30)}' is not a number`);
    total += c; n++; if (!newest || day > newest) newest = day;
  });
  if (noDate === rows.length) throw new Unmeasurable(`no row has a readable date in column '${dc}'`);
  if (!n) throw new Unmeasurable(`the export has no rows for ${month}`);
  const nowMonth = now.toISOString().slice(0, 7);
  if (month === nowMonth && maxStaleDays > 0) {
    const age = (Date.parse(now.toISOString().slice(0, 10)) - Date.parse(newest)) / 86400000;
    if (age > maxStaleDays) throw new Unmeasurable(`the newest row in the export is ${newest}, ${age} days old (limit ${maxStaleDays}); the export is not being refreshed`);
  }
  return { total: Math.round(total * 1e6) / 1e6, rows: n, newest };
}

async function main() {
  const a = parseCli(process.argv.slice(2), { file: "value", budget: "value", "alert-pct": "value", month: "value", "date-column": "value", "cost-column": "value", currency: "value", "max-stale-days": "value", webhook: "value", "webhook-on-ok": "flag", json: "flag", help: "flag" });
  if (a.help) { console.log(USAGE); process.exit(0); }
  if (a._.length) throw new Usage("no positional arguments are accepted");
  if (!a.file) throw new Usage("--file is required");
  if (a.budget === undefined) throw new Usage("--budget is required");
  const budget = num("budget", a.budget, 0.000001, 1e9), alertPct = num("alert-pct", a["alert-pct"] ?? "80", 1, 1000), stale = num("max-stale-days", a["max-stale-days"] ?? "3", 0, 366);
  const month = a.month ?? new Date().toISOString().slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month)) throw new Usage("--month must be YYYY-MM");
  const cur = (a.currency ?? "").trim(); if (!/^[A-Za-z$€£¥₹]{0,5}$/.test(cur)) throw new Usage("--currency must be a short code such as USD");
  const hook = webhookUrl(a);
  let res;
  try {
    const t = totalMonth(loadRows(a.file), { month, dateColumn: a["date-column"], costColumn: a["cost-column"], maxStaleDays: stale });
    const pct = (t.total / budget) * 100, f = (x) => `${x.toFixed(2)}${cur ? " " + cur : ""}`;
    const detail = `${month}: ${f(t.total)} of ${f(budget)} (${pct.toFixed(1)}%), ${t.rows} rows, newest ${t.newest}`;
    const extra = { month, spend: t.total, budget, percent: Number(pct.toFixed(1)), alert_pct: alertPct };
    res = pct >= alertPct ? { tool: "cdn-spend", status: pct >= 100 ? "OVER_BUDGET" : "NEAR_BUDGET", exit: EXIT.BREACHED, detail, extra } : { tool: "cdn-spend", status: "OK", exit: EXIT.OK, detail, extra };
  } catch (e) {
    if (!(e instanceof Unmeasurable)) throw e;
    res = { tool: "cdn-spend", status: "COULD_NOT_MEASURE", exit: EXIT.COULD_NOT_MEASURE, detail: e.message };
  }
  await emit(res, a, hook);
  process.exit(res.exit);
}
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) runMain(USAGE, main);
