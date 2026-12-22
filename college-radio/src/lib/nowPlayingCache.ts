import "server-only";
import { type NowPlayingData, parseNowPlaying } from "./azuracast";

/**
 * Server-side cache for AzuraCast's now-playing/history: one upstream request per NOWPLAYING_CACHE_SECONDS (default 8, allowed 1-30)
 * no matter how many browsers ask. One refresh at a time. If AzuraCast fails, the last good answer is served for at most
 * NOWPLAYING_STALE_SECONDS (default 30) and marked stale; after that the route answers 502 and the site shows its "unreachable" state.
 * After a FAILED refresh AzuraCast is not asked again for min(cache period, 5 s): requests in that time are answered at once from the stale copy (or 502)
 * instead of each one starting its own upstream call and waiting up to 4 s for it.
 */
const secs = (v: string | undefined, d: number, min: number, max: number) => { if (v === undefined || v.trim() === "") return d; const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : d; }; // empty = not set (Number("") would be 0)
export const cacheMs = () => secs(process.env.NOWPLAYING_CACHE_SECONDS, 8, 1, 30) * 1000;
const staleMs = () => secs(process.env.NOWPLAYING_STALE_SECONDS, 30, 0, 300) * 1000;
const MAX_BYTES = 2_000_000;

export type NowPlayingResult = { ok: true; data: NowPlayingData; stale: boolean; ageMs: number } | { ok: false; reason: "not-configured" | "unreachable" };
let cached: { at: number; data: NowPlayingData } | null = null;
let inflight: Promise<void> | null = null;
let retryAt = 0; // no new upstream call before this time (set after a failed refresh)
export const upstreamCalls = { count: 0 }; // observable by tests through the route's headers

const upstreamBase = () => (process.env.AZURACAST_INTERNAL_URL || process.env.NEXT_PUBLIC_AZURACAST_BASE_URL || "").replace(/\/+$/, "");
async function refresh() {
  const base = upstreamBase(), station = process.env.NEXT_PUBLIC_AZURACAST_STATION_ID || "";
  upstreamCalls.count++;
  const res = await fetch(`${base}/api/nowplaying/${encodeURIComponent(station)}`, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4000), headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`AzuraCast responded ${res.status}`);
  const text = await res.text();
  if (text.length > MAX_BYTES) throw new Error("AzuraCast reply too large");
  cached = { at: Date.now(), data: parseNowPlaying(JSON.parse(text)) };
  retryAt = 0;
}

export async function getNowPlaying(): Promise<NowPlayingResult> {
  if (!upstreamBase() || !process.env.NEXT_PUBLIC_AZURACAST_STATION_ID) return { ok: false, reason: "not-configured" };
  if ((!cached || Date.now() - cached.at >= cacheMs()) && Date.now() >= retryAt) {
    inflight ??= refresh().catch(e => { retryAt = Date.now() + Math.min(cacheMs(), 5000); console.error("now-playing not refreshed:", e instanceof Error ? e.message : e); }).finally(() => { inflight = null; });
    await inflight;
  }
  const age = cached ? Date.now() - cached.at : Infinity;
  if (!cached || age > cacheMs() + staleMs()) return { ok: false, reason: "unreachable" };
  return { ok: true, data: cached.data, stale: age >= cacheMs(), ageMs: age };
}
