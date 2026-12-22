import { HttpError } from "./http";
import type { LogFilter } from "./types";

/** A text filter: NUL bytes are dropped (PostgreSQL cannot store them, so they must never reach a query), empty means "no filter". */
export const text = (v: string | null, name: string): string | undefined => {
  if (v === null) return undefined;
  const s = v.replace(/\u0000/g, "").trim();
  if (!s) return undefined;
  if (s.length > 200) throw new HttpError(400, `${name} is too long`);
  return s;
};

/** A time bound: must be a real date; stored timestamps are ISO strings, so the value is normalised to ISO. */
export const when = (v: string | null, name: string): string | undefined => {
  const s = text(v, name);
  if (s === undefined) return undefined;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) throw new HttpError(400, `${name} is not a valid date`);
  return new Date(ms).toISOString();
};


/** Reads the activity-log filters from a query string (shared by the list and the CSV export, so both always mean the same thing). */
export function parseLogFilter(q: URLSearchParams): LogFilter {
  const filter: LogFilter = {
    from: when(q.get("from"), "from"),
    to: when(q.get("to"), "to"),
    operator: text(q.get("operator"), "operator"),
    action: text(q.get("action"), "action"),
    status: text(q.get("status"), "status"),
  };
  const l = text(q.get("limit"), "limit");
  if (l !== undefined) {
    if (!/^\d{1,4}$/.test(l) || Number(l) < 1) throw new HttpError(400, "limit must be a whole number from 1 to 500");
    filter.limit = Math.min(Number(l), 500);
  }
  return filter;
}
