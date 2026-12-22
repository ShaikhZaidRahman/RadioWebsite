import type { Programme } from "./data";
const DAY = 1440, WEEK = 7 * DAY;
const mins = (t: string) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
/** Minutes since Monday 00:00 in the station timezone. */
export function stationMinutes(now: Date, tz: string) {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now);
  const g = (k: string) => parts.find(p => p.type === k)!.value;
  return ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(g("weekday")) * DAY + Number(g("hour")) * 60 + Number(g("minute"));
}
export function scheduleState(list: Programme[], now: Date, tz: string) {
  const n = stationMinutes(now, tz);
  const slots = list.map(p => { const s = p.day * DAY + mins(p.start); let e = p.day * DAY + mins(p.end); if (e <= s) e += DAY; return { p, s, e }; });
  const cur = slots.find(x => (n >= x.s && n < x.e) || (n + WEEK >= x.s && n + WEEK < x.e));
  const next = slots.filter(x => x !== cur).map(x => ({ p: x.p, d: (((x.s - n) % WEEK) + WEEK) % WEEK })).sort((a, b) => a.d - b.d)[0];
  return { current: cur?.p ?? null, next: next?.p ?? null, minutesToNext: next?.d ?? null };
}
