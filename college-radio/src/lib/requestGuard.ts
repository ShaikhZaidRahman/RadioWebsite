// Request checks for the public song-request endpoint. No Next imports, so scripts can test it directly.
import { createHmac, randomBytes } from "node:crypto";

export const MAX_BODY_BYTES = 5000;
export const WINDOW_MS = 300_000; // default window (5 minutes); SONG_REQUESTS_WINDOW_SECONDS overrides it

const positive = (v: string | undefined, d: number) => { const n = Number(v); return Number.isInteger(n) && n > 0 ? n : d; };

/**
 * The visitor's address, or null when it cannot be known. X-Forwarded-For is written by the client unless a reverse proxy you
 * control appends to it, so it is only read when TRUST_PROXY=true, and then only the LAST entry (the one your proxy added).
 */
export function visitorIp(headers: Headers, env: Record<string, string | undefined> = process.env): string | null {
  if (env.TRUST_PROXY !== "true") return null;
  const last = (headers.get("x-forwarded-for") ?? "").split(",").pop()?.trim();
  return last ? last.slice(0, 64) : null;
}

const secret = randomBytes(32);
/** Opaque per-visitor value for the Control Room's own rate limit. The address itself never leaves this server. */
export const clientIdFor = (ip: string, key?: string) => createHmac("sha256", key || secret).update(ip).digest("hex").slice(0, 32);

export const DAILY_TOTAL = 100; // default for SONG_REQUESTS_DAILY_TOTAL: "the RJ accepts only the top 100 requests of the day"
export const DAY_TIMEZONE = "Asia/Kolkata"; // default for SONG_REQUESTS_DAY_TIMEZONE: the time zone whose midnight starts a new day

/** Calendar date (YYYY-MM-DD) of `now` in the given IANA time zone; an unknown zone falls back to the default. */
export function dayKey(now: number, timeZone: string = DAY_TIMEZONE): string {
  for (const tz of [timeZone, DAY_TIMEZONE]) {
    try { return new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(now); } catch { /* try the default */ }
  }
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * In memory (per server process). take() checks and records in one synchronous step, so parallel requests cannot all pass the
 * check before any of them is counted. Only accepted requests are stored, so memory is bounded.
 * Three limits, all counting accepted requests:
 *  - per visitor: SONG_REQUESTS_PER_VISITOR (default 1) per window (SONG_REQUESTS_WINDOW_SECONDS, default 300 = 5 minutes).
 *    Needs a known address (TRUST_PROXY=true). With an unknown address all visitors share one bucket (fail closed): the same
 *    per-visitor limit, or SONG_REQUESTS_TOTAL instead when that is set.
 *  - optional station-wide limit per window: SONG_REQUESTS_TOTAL (default: not set).
 *  - station-wide daily cap: SONG_REQUESTS_DAILY_TOTAL (default 100) per calendar day in SONG_REQUESTS_DAY_TIMEZONE (default Asia/Kolkata).
 */
export function createLimiter(env: Record<string, string | undefined> = process.env) {
  const perVisitor = positive(env.SONG_REQUESTS_PER_VISITOR, 1);
  const total = env.SONG_REQUESTS_TOTAL ? positive(env.SONG_REQUESTS_TOTAL, 0) || undefined : undefined; // not set / invalid = no burst limit
  const dailyTotal = positive(env.SONG_REQUESTS_DAILY_TOTAL, DAILY_TOTAL);
  const timeZone = env.SONG_REQUESTS_DAY_TIMEZONE || DAY_TIMEZONE;
  const windowMs = positive(env.SONG_REQUESTS_WINDOW_SECONDS, WINDOW_MS / 1000) * 1000;
  let hits: { t: number; ip: string | null }[] = [];
  let day = "", daily = 0;
  const rollDay = (now: number) => { const k = dayKey(now, timeZone); if (k !== day) { day = k; daily = 0; } };
  return {
    take(ip: string | null, now = Date.now()): boolean {
      hits = hits.filter(h => now - h.t < windowMs);
      rollDay(now);
      if (daily >= dailyTotal) return false;
      if (total !== undefined && hits.length >= total) return false;
      if ((ip !== null || total === undefined) && hits.filter(h => h.ip === ip).length >= perVisitor) return false; // unknown address + explicit total: the total governs the shared bucket
      hits.push({ t: now, ip });
      daily++;
      return true;
    },
    /** True when today's cap is used up (lets the route give a different message than "try again in a few minutes"). */
    dailyFull(now = Date.now()): boolean { rollDay(now); return daily >= dailyTotal; },
    dailyTotal,
  };
}

/** Reads at most `max` bytes and stops as soon as there are more (a chunked body has no Content-Length to check). null = too large. */
export async function readCapped(req: Request, max = MAX_BODY_BYTES): Promise<string | null> {
  if (Number(req.headers.get("content-length") ?? 0) > max) return null;
  if (!req.body) return "";
  const reader = req.body.getReader(), chunks: Uint8Array[] = [];
  for (let size = 0; ;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) { void reader.cancel().catch(() => { /* connection already gone */ }); return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * Refuses requests another website could make a visitor's browser send. A JSON content type cannot be sent cross-site without a
 * CORS preflight (we allow none), and a browser's Origin header must name this site. Returns a status to answer with, or null.
 */
export function crossSiteProblem(headers: Headers, siteUrl?: string): 403 | 415 | null {
  const origin = headers.get("origin");
  if (origin !== null) {
    let host = "";
    try { host = new URL(origin).host; } catch { return 403; } // includes "null"
    let site = "";
    try { site = new URL(siteUrl || "").host; } catch { /* not configured */ }
    if (!host || (host !== headers.get("host") && host !== site)) return 403;
  } else if (headers.get("sec-fetch-site") === "cross-site") return 403;
  const type = (headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  return type === "application/json" ? null : 415;
}
