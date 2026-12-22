import { storage } from "./adapters/storage";

/**
 * Sliding-window rate limit stored in the database (table rate_hits), so the limit is shared by every app and worker process
 * and by every host that uses the same database. True = allowed and counted.
 */
export function rateLimit(key: string, max: number, windowMs: number): Promise<boolean> {
  return storage.rateHit(key, max, windowMs, Date.now());
}
