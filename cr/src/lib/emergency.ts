import { backend } from "./adapters/announcement";
import { storage } from "./adapters/storage";
import { UNREACHABLE_GRACE_MS } from "./adapters/announcement";
import type { EmergencyEvent, EmergencySettings, SessionUser } from "./types";

/** The exact phrase that must be typed to start an emergency broadcast. A boolean "confirmed" is not enough for this. */
export const EMERGENCY_PHRASE = "EMERGENCY";

const LOG = { destination: "PA_ONLY", priority: "priority" } as const;
let unreachableSince: number | null = null;

export interface EmergencyView {
  settings: EmergencySettings;
  /** Why starting is impossible right now (null when it is possible). */
  blocked: string | null;
  active: EmergencyEvent | null;
  engine: { name: string; simulated: boolean; state: "idle" | "active" | "unreachable" | "n/a"; message: string | null };
  recent: EmergencyEvent[];
}

/** Why an emergency broadcast cannot be started now (also used by the start route, so the page and the route never disagree). */
export async function emergencyBlockedReason(settings?: EmergencySettings): Promise<string | null> {
  const s = settings ?? await storage.getEmergencySettings();
  if (!s.enabled) return "The emergency output is switched off (an administrator turns it on).";
  if (s.announcement_id == null) return "No emergency clip has been chosen.";
  const clip = await storage.getAnnouncement(s.announcement_id);
  if (!clip) return "The chosen emergency clip no longer exists. An administrator must choose another.";
  if (clip.status !== "active") return "The chosen emergency clip is archived. An administrator must choose another.";
  if (!backend.simulated && !backend.emergency?.configured()) return "LIQUIDSOAP_EMERGENCY_TOKEN is not set (or equals the control token): the app cannot reach the emergency path.";
  return null;
}

/**
 * Brings an 'active' event in line with what the engine reports and returns the current picture.
 * Live: the engine says idle -> completed (audited once, by whichever process wins the compare-and-set). Unreachable is NOT idle: the event stays active
 * and the page says contact is lost; after a grace period it is closed as 'lost' (it may or may not still be playing).
 * Simulated: nothing is ever broadcast; the event ends after the clip's length.
 */
export async function emergencyView(): Promise<EmergencyView> {
  const settings = await storage.getEmergencySettings();
  let active = (await storage.activeEmergencyEvent()) ?? null;
  let engine: EmergencyView["engine"] = { name: backend.name, simulated: backend.simulated, state: "n/a", message: null };
  if (backend.emergency && !backend.simulated) {
    const st = await backend.emergency.status();
    engine = { ...engine, state: st.state, message: st.message };
    if (st.state === "unreachable") unreachableSince ??= Date.now(); else unreachableSince = null;
    if (active && st.state === "idle") {
      const detail = "Liquidsoap reports the emergency path idle: the clip finished (or was stopped from outside this app).";
      if (await storage.endEmergencyEvent(active.id, "completed", null, detail))
        await storage.addLog({ operator: "System", action: "emergency_end", title: active.title, ...LOG, status: "completed", detail: `Event #${active.id}: ${detail}` });
      active = (await storage.activeEmergencyEvent()) ?? null;
    } else if (active && st.state === "unreachable" && unreachableSince !== null && Date.now() - unreachableSince >= UNREACHABLE_GRACE_MS) {
      const detail = `Lost contact with Liquidsoap: ${st.message}. It may or may not still be playing.`;
      if (await storage.endEmergencyEvent(active.id, "lost", null, detail))
        await storage.addLog({ operator: "System", action: "emergency_end", title: active.title, ...LOG, status: "lost", detail: `Event #${active.id}: ${detail}` });
      active = (await storage.activeEmergencyEvent()) ?? null;
    }
  } else if (active) {
    const clip = active.announcement_id ? await storage.getAnnouncement(active.announcement_id) : undefined;
    const len = (clip?.duration_sec ?? 8) * 1000;
    if (Date.now() - Date.parse(active.started_at) >= len) {
      const detail = "Simulated emergency finished. Nothing was broadcast.";
      if (await storage.endEmergencyEvent(active.id, "completed", null, detail))
        await storage.addLog({ operator: "System", action: "emergency_end", title: active.title, ...LOG, status: "completed", detail: `Event #${active.id}: ${detail}` });
      active = (await storage.activeEmergencyEvent()) ?? null;
    }
  }
  return { settings, blocked: await emergencyBlockedReason(settings), active, engine, recent: await storage.recentEmergencyEvents(10) };
}

export async function auditEmergencyDenied(user: SessionUser, why: string, title: string | null) {
  await storage.addLog({ operator: user.displayName, action: "emergency_start", title, ...LOG, status: "denied", detail: why });
}
export { LOG as EMERGENCY_LOG };
