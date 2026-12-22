import type { Programme } from "./data";
const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");

/**
/**
 * Station schedule from AzuraCast 0.23.7: GET {base}/api/station/{station}/schedule?start=YYYY-MM-DD&end=YYYY-MM-DD
 * VERIFIED against the 0.23.7 source (session 32): Controller/Api/Stations/ScheduleAction.php, Entity/Api/StationSchedule.php,
 * Entity/ApiGenerator/ScheduleApiGenerator.php, Controller/Api/Traits/HasScheduleDisplay.php, AcceptsDateRange.php, Utilities/DateRange.php.
 * - Reply: a plain JSON array of {id, type ("playlist"|"streamer"), name, title, description, start_timestamp (unix s), start (ISO 8601 with offset),
 *   end_timestamp, end, is_now}. `title` and `name` are both the playlist name or the streamer's display name.
 * - `id` is the id of the schedule RULE and repeats for every day it occurs: it is not an occurrence id and is not used here.
 * - `description` is only a generated, translated label ("Playlist: <name>", "Streamer: <name>"), not show text: NOT shown (description is "").
 * - `start`/`end` are parsed in the STATION's time zone; a date-only `end` means the end of that day. An entry is returned when it OVERLAPS the range
 *   (DateRange::isWithin), so an overnight entry that began yesterday can appear.
 * - With `start` the reply is cached by AzuraCast for 600 s, and `is_now` is computed when that reply was built. So `is_now` can be up to 10 minutes
 *   old and is deliberately NOT used: current/next are recomputed from the weekly slots (scheduleState) every 30 s in the browser.
 * - Without `start` the endpoint returns only the next `rows` (default 5) entries; not used, because the pages need a whole week.
 * - Entries are PLAYLISTS and STREAMERS, which are not always the same as shows; a one-off event (start/end date) is shown as a weekly slot.
 * Used on the server only (imported by pages and the cache below); has no browser or "server-only" dependency so the test can load it.
 */
export type ScheduleResult =
  | { ok: true; programmes: Programme[]; stale: boolean; ageMs: number; items: number }
  | { ok: false; reason: "not-configured" | "unreachable" };

const DAY = 86400;
const hueOf = (s: string) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) % 360; return h; };
const toSec = (ts: unknown, iso: unknown): number | null => {
  if (typeof ts === "number" && Number.isFinite(ts) && ts > 0) return Math.floor(ts);
  if (typeof iso === "string") { const t = Date.parse(iso); if (Number.isFinite(t)) return Math.floor(t / 1000); }
  return null;
};
export function stationParts(sec: number, tz: string) {
  const p = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(sec * 1000));
  const g = (k: string) => p.find(x => x.type === k)!.value;
  return { day: ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(g("weekday")), hhmm: `${g("hour")}:${g("minute")}` };
}
/** Pure: AzuraCast schedule JSON -> weekly programme slots (one per distinct day + start + title). A bad item is skipped. */
export function parseSchedule(j: unknown, tz: string): Programme[] {
  const list = Array.isArray(j) ? j.slice(0, 2000) : [];
  const out = new Map<string, Programme>();
  for (const it of list as any[]) {
    const s = toSec(it?.start_timestamp, it?.start), e = toSec(it?.end_timestamp, it?.end);
    const name = typeof it?.title === "string" && it.title.trim() ? it.title.trim().slice(0, 120) : typeof it?.name === "string" ? it.name.trim().slice(0, 120) : "";
    if (s === null || e === null || e <= s || e - s > DAY || !name) continue; // a slot longer than a day is not a programme slot
    const a = stationParts(s, tz), b = stationParts(e, tz);
    const id = `az-${a.day}-${a.hhmm}-${slugify(name)}`;
    if (out.has(id)) continue;
    out.set(id, { id, slug: slugify(name), name, rj: it?.type === "streamer" ? name : "", day: a.day, start: a.hhmm, end: b.hhmm,
      description: "", hue: hueOf(name) });
  }
  return [...out.values()];
}

const secs = (v: string | undefined, d: number, min: number, max: number) => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : d; };
const ttlMs = () => secs(process.env.SCHEDULE_CACHE_SECONDS, 300, 5, 3600) * 1000;
const staleMs = () => secs(process.env.SCHEDULE_STALE_SECONDS, 86400, 0, 7 * 86400) * 1000;
const MAX_BYTES = 2_000_000;
const base = () => (process.env.AZURACAST_INTERNAL_URL || process.env.NEXT_PUBLIC_AZURACAST_BASE_URL || "").replace(/\/+$/, "");
export const scheduleConfigured = () => Boolean(base() && process.env.NEXT_PUBLIC_AZURACAST_STATION_ID);
export const scheduleCalls = { count: 0 };
let cached: { at: number; programmes: Programme[]; items: number } | null = null;
let inflight: Promise<void> | null = null;
let failedAt = 0;
const ymd = (d: Date, tz: string) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);

async function refresh() {
  const tz = process.env.NEXT_PUBLIC_STATION_TIMEZONE || "Asia/Kolkata";
  const now = new Date(), end = new Date(now.getTime() + 7 * DAY * 1000);
  const url = `${base()}/api/station/${encodeURIComponent(process.env.NEXT_PUBLIC_AZURACAST_STATION_ID || "")}/schedule?start=${ymd(now, tz)}&end=${ymd(end, tz)}`;
  scheduleCalls.count++;
  const res = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`AzuraCast schedule responded ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("AzuraCast schedule reply too large");
  const j = JSON.parse(text);
  const programmes = parseSchedule(j, tz);
  cached = { at: Date.now(), programmes, items: Array.isArray(j) ? j.length : 0 };
}

/** Cached (SCHEDULE_CACHE_SECONDS, default 300), one refresh at a time, stale copy kept for SCHEDULE_STALE_SECONDS (default 86400). Never throws. */
export async function getAzuraCastSchedule(): Promise<ScheduleResult> {
  if (!scheduleConfigured()) return { ok: false, reason: "not-configured" };
  const now = Date.now();
  if ((!cached || now - cached.at >= ttlMs()) && now - failedAt >= 10_000) {
    inflight ??= refresh().then(() => { failedAt = 0; }, e => { failedAt = Date.now(); console.error("schedule not refreshed:", e instanceof Error ? e.message : e); }).finally(() => { inflight = null; });
    await inflight;
  }
  const age = cached ? Date.now() - cached.at : Infinity;
  if (!cached || age > ttlMs() + staleMs()) return { ok: false, reason: "unreachable" };
  return { ok: true, programmes: cached.programmes, stale: age >= ttlMs(), ageMs: age, items: cached.items };
}
export function resetScheduleCache() { cached = null; inflight = null; failedAt = 0; scheduleCalls.count = 0; }
