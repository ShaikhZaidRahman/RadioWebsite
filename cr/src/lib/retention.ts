import { storage } from "./adapters/storage";
import { config } from "./config";

let last = 0;
/**
 * Erases song-request personal data (contact, requester name) older than REQUEST_CONTACT_RETENTION_DAYS (default 30; 0 = never).
 * The song, artist, message, status and moderation trail stay. Called by the worker once a minute and, throttled, by the
 * requests API so it also works with WORKER_MODE=off. `force` skips the throttle (worker, tests). Never throws: housekeeping must not break callers.
 */
export async function sweepRequestContacts(force = false, now = Date.now()): Promise<number> {
  const days = config.website.contactRetentionDays;
  if (days <= 0) return 0;
  if (!force && now - last < 60_000) return 0;
  last = now;
  try {
    const n = await storage.purgeSongRequestPersonalData(new Date(now - days * 86_400_000).toISOString());
    if (n > 0) await storage.addLog({ operator: "system", action: "request_retention", title: "Song requests", status: "success", detail: `Erased contact details of ${n} request(s) older than ${days} days` });
    return n;
  } catch (e) { console.error("[retention] sweep failed:", e instanceof Error ? e.message : e); return 0; }
}
