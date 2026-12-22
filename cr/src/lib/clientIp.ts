import type { LockoutPolicy } from "./adapters/storage";

/**
 * Per-account lockout: 5 consecutive failures, then 30 s, 60 s, 2 min ... capped at 15 min; forgiven after 15 quiet minutes.
 * The per-IP counter uses the same curve with 4x the threshold, so one shared campus NAT address is not locked by a few typos.
 */
export const LOGIN_LOCKOUT: LockoutPolicy = { threshold: 5, baseMs: 30_000, maxMs: 15 * 60_000, resetAfterMs: 15 * 60_000 };

/**
 * Source address for rate limiting. X-Forwarded-For is client-controlled unless a trusted reverse proxy sets it, so it is only
 * believed when TRUST_PROXY=true. Otherwise every request shares one bucket "direct" (safe default: stricter, never spoofable).
 */
export function clientIp(req: Request): string {
  if (process.env.TRUST_PROXY === "true") {
    const xf = req.headers.get("x-forwarded-for");
    if (xf) { const last = xf.split(",").map((s) => s.trim()).filter(Boolean); if (last.length) return last[last.length - 1].slice(0, 64); }
  }
  return "direct";
}
