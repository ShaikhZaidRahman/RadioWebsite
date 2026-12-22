/** Calendar-date helpers for the station time zone. Dates are 'YYYY-MM-DD' strings; they compare correctly as strings. */
const YMD = /^(\d{4})-(\d{2})-(\d{2})$/;

/** True for a real calendar date written YYYY-MM-DD (2026-02-30 is refused). */
export function validYmd(s: unknown): s is string {
  if (typeof s !== "string") return false;
  const m = YMD.exec(s);
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 2000 || y > 2100) return false;
  const t = new Date(Date.UTC(y, mo - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === mo - 1 && t.getUTCDate() === d;
}

/** The calendar date at instant `ms` in IANA time zone `tz`. */
export function localDate(ms: number, tz: string): string {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)!.value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

/** A clip is expired once the local date is AFTER its last valid day. null never expires. */
export const isExpired = (expiresOn: string | null | undefined, ms: number, tz: string) => !!expiresOn && localDate(ms, tz) > expiresOn;
