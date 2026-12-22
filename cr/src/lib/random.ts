import { azuracast } from "./adapters/azuracast";
import { backend } from "./adapters/announcement";
import { storage } from "./adapters/storage";
import { HttpError } from "./http";
import { isExpired, localDate } from "./dates";
import type { Destination, RandomSettings } from "./types";

/**
 * Random announcements (plan 6.3 phase 3). DISABLED by default (migration 007 inserts enabled = 0).
 *
 * Called by the background worker leader once per tick. Evaluated in this order; the first rule that says no wins and nothing is queued:
 *   enabled -> not paused -> due -> allowed hours -> minimum gap -> live RJ -> queue idle -> an eligible clip that is not the last one played.
 * Every automatic trigger writes ONE audit line (action "random_trigger") in the same transaction as the queue item.
 * An automatic trigger is always `normal` priority and never forced; it uses the destination its CATEGORY is restricted to.
 * Each safeguard line carries a `SAFEGUARD:` tag so scripts/session15-tools/run-random-mutations.sh can switch exactly one off and prove a test notices.
 */

export type LiveDjState = "live" | "not_live" | "unknown";
export interface RandomEnv {
  /** epoch ms; tests pass a fixed clock */
  now: number;
  /** Is a live RJ on air? Default reads the station snapshot. */
  liveDj: () => Promise<LiveDjState>;
  /** [0,1). Tests pass a fixed sequence. */
  rand: () => number;
}
export type RandomOutcome =
  | { result: "disabled" | "paused" | "armed" | "not_due" | "lost_race" }
  | { result: "blocked"; reason: string }
  | { result: "triggered"; queueId: number; announcementId: number; destination: Destination };

/** Live RJ state for the safeguard. AzuraCast unreachable/unconfigured (a demo snapshot) is UNKNOWN, which blocks on a real backend (fail closed). */
export async function defaultLiveDj(): Promise<LiveDjState> {
  const snap = await azuracast.getSnapshot();
  if (snap.mode === "live") return snap.isLiveDj ? "live" : "not_live";
  // Nothing can be broadcast in simulated mode, so dry runs are not blocked just because there is no station to ask.
  return backend.simulated ? "not_live" : "unknown";
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;
export const minutesOf = (hhmm: string) => { const m = HHMM.exec(hhmm); return m ? Number(m[1]) * 60 + Number(m[2]) : NaN; };

export function validTimezone(tz: string) { try { new Intl.DateTimeFormat("en-GB", { timeZone: tz }); return tz.length > 0 && tz.length <= 64; } catch { return false; } }

/** Minutes since local midnight at instant `ms` in time zone `tz`. */
export function localMinutes(ms: number, tz: string) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date(ms));
  const get = (t: string) => Number(parts.find((p) => p.type === t)!.value);
  return get("hour") * 60 + get("minute");
}
/** from <= t < to; a window that ends before it starts runs over midnight (22:00-06:00). from == to is refused by validation. */
export function inAllowedHours(ms: number, s: Pick<RandomSettings, "timezone" | "allowed_from" | "allowed_to">) {
  const t = localMinutes(ms, s.timezone), a = minutesOf(s.allowed_from), b = minutesOf(s.allowed_to);
  return a < b ? t >= a && t < b : t >= a || t < b;
}

export interface RandomSettingsInput { enabled: boolean; timezone: string; allowed_from: string; allowed_to: string; min_gap_minutes: number; max_gap_minutes: number; allow_during_live_dj: boolean }
/** Validates an admin's settings (throws HttpError 400). */
export function validateRandomSettings(b: Record<string, unknown>): RandomSettingsInput {
  const bool = (v: unknown, n: string) => { if (typeof v !== "boolean") throw new HttpError(400, `${n} must be true or false`); return v; };
  const timezone = typeof b.timezone === "string" ? b.timezone.trim() : "";
  if (!validTimezone(timezone)) throw new HttpError(400, "timezone must be a valid IANA time zone name (for example Asia/Kolkata or UTC)");
  const allowed_from = typeof b.allowed_from === "string" ? b.allowed_from : "", allowed_to = typeof b.allowed_to === "string" ? b.allowed_to : ""; // never String(): an object with its own toString would throw a 500
  if (!HHMM.test(allowed_from) || !HHMM.test(allowed_to)) throw new HttpError(400, "allowed_from and allowed_to must be times like 09:00");
  if (allowed_from === allowed_to) throw new HttpError(400, "allowed_from and allowed_to must differ (use 00:00 to 23:59 for the whole day)");
  const gap = (v: unknown, n: string) => { if (typeof v !== "number" || !Number.isInteger(v) || v < 1 || v > 1440) throw new HttpError(400, `${n} must be a whole number of minutes from 1 to 1440`); return v; };
  const min_gap_minutes = gap(b.min_gap_minutes, "min_gap_minutes"), max_gap_minutes = gap(b.max_gap_minutes, "max_gap_minutes");
  if (max_gap_minutes < min_gap_minutes) throw new HttpError(400, "max_gap_minutes must not be smaller than min_gap_minutes");
  return { enabled: bool(b.enabled, "enabled"), timezone, allowed_from, allowed_to, min_gap_minutes, max_gap_minutes, allow_during_live_dj: bool(b.allow_during_live_dj, "allow_during_live_dj") };
}

/** Next due time: now + a random number of minutes between the minimum and maximum gap. */
export const nextDueAfter = (nowMs: number, s: Pick<RandomSettings, "min_gap_minutes" | "max_gap_minutes">, rand: () => number) =>
  nowMs + Math.round((s.min_gap_minutes + rand() * (s.max_gap_minutes - s.min_gap_minutes)) * 60_000);

const hhmm = (ms: number, tz: string) => { const m = localMinutes(ms, tz); return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`; };

export async function evaluateRandom(env: Partial<RandomEnv> = {}): Promise<RandomOutcome> {
  const now = env.now ?? Date.now(), rand = env.rand ?? Math.random, liveDj = env.liveDj ?? defaultLiveDj;
  const s = await storage.getRandomSettings();
  if (!s.enabled) return { result: "disabled" };
  if (s.paused) return { result: "paused" }; // SAFEGUARD:pause
  if (s.next_due_at === 0) { // enabled by an older process or by hand: arm the timer instead of firing at once
    await storage.updateRandomSettings({ next_due_at: nextDueAfter(now, s, rand) }, s.updated_by);
    return { result: "armed" };
  }
  if (now < s.next_due_at) return { result: "not_due" };

  // Rules are evaluated only once the slot is due. A blocked slot stays due and is retried on the next tick; the reason is audited once.
  const block = async (reason: string): Promise<RandomOutcome> => {
    if (s.last_skip_reason !== reason) {
      await storage.setRandomSkipReason(reason);
      await storage.addLog({ operator: "Random", action: "random_skip", status: "skipped", detail: `Due, but not triggered: ${reason}` });
    }
    return { result: "blocked", reason };
  };
  const hoursOk = inAllowedHours(now, s);
  if (!hoursOk) return block(`outside the allowed hours (${s.allowed_from} to ${s.allowed_to}, ${s.timezone})`); // SAFEGUARD:hours
  const today = localDate(now, s.timezone);
  if (await storage.isQuietDate(today)) return block(`${today} is a quiet date (${s.timezone}): no automatic announcements today`); // SAFEGUARD:quietdate
  const sinceLast = now - s.last_trigger_at;
  if (sinceLast < s.min_gap_minutes * 60_000) return block(`minimum gap of ${s.min_gap_minutes} min not reached (last automatic trigger ${Math.round(sinceLast / 60_000)} min ago)`); // SAFEGUARD:gap
  let dj: LiveDjState = "not_live";
  if (!s.allow_during_live_dj) {
    dj = await liveDj();
    if (dj === "live") return block("a live RJ is on air and random announcements are not allowed during live shows"); // SAFEGUARD:livedj
    if (dj === "unknown") return block("cannot tell whether a live RJ is on air (station status unavailable); failing closed"); // SAFEGUARD:livedj-unknown
  }
  const busy = (await storage.queueByStatus("pending")).length + (await storage.queueByStatus("playing")).length;
  if (busy > 0) return block("the announcement queue is not empty"); // SAFEGUARD:queue

  const everyone = await storage.randomCandidates();
  const all = everyone.filter((c) => !isExpired(c.announcement.expires_on, now, s.timezone)); // SAFEGUARD:expiry
  const expiredCount = everyone.length - all.length;
  // Event day: only the clips listed for today may be chosen (they must also pass every other rule above and below).
  const eventIds = await storage.eventDayClipIds(today);
  const pool = eventIds ? all.filter((c) => eventIds.includes(c.announcement.id)) : all; // SAFEGUARD:eventday
  const candidates = pool.filter((c) => c.announcement.id !== s.last_announcement_id); // SAFEGUARD:repeat
  const expiredNote = expiredCount ? ` (${expiredCount} expired clip(s) skipped)` : "";
  if (!candidates.length) return block(pool.length ? "the only eligible clip was the one played last (no immediate repeat)"
    : eventIds ? `${today} is an event day but none of its listed clips is eligible (active, ticked for random play, category enabled, not expired)${expiredNote}`
    : `no eligible clip (needs an active, unexpired clip ticked for random play in an enabled category)${expiredNote}`);

  const pick = candidates[Math.min(candidates.length - 1, Math.floor(rand() * candidates.length))];
  const a = pick.announcement;
  const nextDue = nextDueAfter(now, s, rand);
  const q = await storage.queueFromRandom(s.next_due_at, { nextDue, nowMs: now, announcementId: a.id }, {
    announcement_id: a.id, title: a.title, destination: pick.destination, // SAFEGUARD:destination
    priority: "normal", requested_by: "Random announcements (automatic)", status: "pending", duration_sec: a.duration_sec ?? 8,
    mode: backend.simulated ? "simulated" : "live",
  }, (item) => ({ action: "random_trigger", // SAFEGUARD:audit
    detail: `Automatic trigger #${item.id}: clip #${a.id} '${a.title}' (category '${a.category}') to ${pick.destination}, normal priority, never forced. `
      + `Rules passed: hours ${hhmm(now, s.timezone)} (window ${s.allowed_from}-${s.allowed_to} ${s.timezone}); last automatic trigger ${s.last_trigger_at ? Math.round(sinceLast / 60_000) + " min ago" : "none yet"} (min gap ${s.min_gap_minutes}); `
      + `live RJ ${s.allow_during_live_dj ? "check off (allowed during live shows)" : dj}; queue empty; ${pool.length - candidates.length ? "excluded last-played clip; " : ""}${candidates.length} clip(s) eligible${eventIds ? ` (event day ${today}: only its listed clips)` : ""}${expiredNote}. Next due about ${new Date(nextDue).toISOString()}.`,
  }));
  if (!q) return { result: "lost_race" };
  return { result: "triggered", queueId: q.id, announcementId: a.id, destination: pick.destination };
}

/** Worker hook. Errors are logged and swallowed: random announcements must never break the queue loop. */
export async function runRandomAnnouncements() {
  try { await evaluateRandom(); } catch (e) { console.error("[random] evaluation failed:", e); }
}
