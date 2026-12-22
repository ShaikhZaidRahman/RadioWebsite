import { NextResponse } from "next/server";
import { backend } from "@/lib/adapters/announcement";
import { storage } from "@/lib/adapters/storage";
import { auditEmergencyDenied, emergencyBlockedReason, emergencyView, EMERGENCY_LOG, EMERGENCY_PHRASE } from "@/lib/emergency";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { can, canUser } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/**
 * Start the emergency broadcast: the one configured clip, on the PA only, through the separate emergency path (not the queue).
 * Needs the forced-announcement permission (eligible role AND the per-user grant), the typed phrase EMERGENCY, the path switched on by an administrator,
 * and (live) the separate token. Every refusal and every outcome is audited.
 */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("station:view", { mutating: true });
    if (!g.ok) return g.res;
    const refuse = async (status: number, why: string, msg: string) => { await auditEmergencyDenied(g.user, why, null); throw new HttpError(status, msg); };
    if (!can(g.user.role, "announcement:force")) await refuse(403, `Role '${g.user.role}' may not start the emergency output (user ${g.user.username})`, "Your role cannot start the emergency output");
    if (!canUser(g.user, "announcement:force")) await refuse(403, `User ${g.user.username} has not been granted the forced-announcement permission`, "You have not been granted permission to send forced announcements, which the emergency output needs. Ask an administrator.");
    // Deliberately NO rate limit: someone who mistypes the phrase must never be locked out in an emergency. The permission, the typed phrase, the single-active rule and the audit trail are the controls.
    let body: Record<string, unknown> = {};
    try { body = await readJson(req); } catch { await refuse(400, "Emergency start was not confirmed (no valid JSON body)", `Type ${EMERGENCY_PHRASE} to confirm`); }
    if (body.confirm !== EMERGENCY_PHRASE) await refuse(400, "Emergency start was not confirmed (the phrase was missing or wrong)", `Type ${EMERGENCY_PHRASE} to confirm`);
    const blocked = await emergencyBlockedReason();
    if (blocked) await refuse(409, `Refused: ${blocked}`, blocked);
    const settings = await storage.getEmergencySettings();
    const clip = (await storage.getAnnouncement(settings.announcement_id!))!;
    const ev = await storage.startEmergencyEvent({ announcement_id: clip.id, title: clip.title, started_by: g.user.displayName, mode: backend.simulated ? "simulated" : "live" });
    if (!ev) {
      await storage.addLog({ operator: g.user.displayName, action: "emergency_start", title: clip.title, ...EMERGENCY_LOG, status: "ignored", detail: "An emergency broadcast is already active; nothing new was sent" });
      throw new HttpError(409, "An emergency broadcast is already active");
    }
    if (backend.simulated) {
      await storage.addLog({ operator: g.user.displayName, action: "emergency_start", title: clip.title, ...EMERGENCY_LOG, status: "simulated",
        detail: `Event #${ev.id} SIMULATED: nothing was sent to any engine and nothing was broadcast; permission announcement:force held by ${g.user.username}` });
      return NextResponse.json({ ...(await emergencyView()), simulated: true }, { status: 201 });
    }
    const res = await backend.emergency!.start(ev.id, clip.filename);
    if (!res.ok) {
      await storage.endEmergencyEvent(ev.id, "stopped", null, `NOT BROADCAST: ${res.message}`);
      await storage.addLog({ operator: g.user.displayName, action: "emergency_start", title: clip.title, ...EMERGENCY_LOG, status: "failed", detail: `Event #${ev.id} NOT BROADCAST: ${res.message}` });
      throw new HttpError(502, `Not broadcast. ${res.message}`);
    }
    await storage.addLog({ operator: g.user.displayName, action: "emergency_start", title: clip.title, ...EMERGENCY_LOG, status: "sent",
      detail: `Event #${ev.id} sent to the emergency path (PA only); confirmed by typed phrase; permission announcement:force held by ${g.user.username}` });
    return NextResponse.json(await emergencyView(), { status: 201 });
  });
}
