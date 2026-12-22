import { NextResponse } from "next/server";
import { backend } from "@/lib/adapters/announcement";
import { storage } from "@/lib/adapters/storage";
import { emergencyView, EMERGENCY_LOG } from "@/lib/emergency";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError } from "@/lib/http";
import { can, canUser } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Stop the emergency broadcast. Same permission as starting it (silencing an emergency message is as serious as sending one); body {confirmed:true}. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("station:view", { mutating: true });
    if (!g.ok) return g.res;
    const refuse = async (status: number, why: string, msg: string) => {
      await storage.addLog({ operator: g.user.displayName, action: "emergency_stop", ...EMERGENCY_LOG, status: "denied", detail: why });
      throw new HttpError(status, msg);
    };
    if (!can(g.user.role, "announcement:force") || !canUser(g.user, "announcement:force")) await refuse(403, `User ${g.user.username} may not stop the emergency output (forced-announcement permission not held)`, "You have not been granted permission to stop the emergency output. Ask an administrator.");
    const body = await readJson(req);
    if (body.confirmed !== true) await refuse(400, "Emergency stop was not confirmed", "The stop must be confirmed");
    const ev = await storage.activeEmergencyEvent();
    if (!ev) throw new HttpError(409, "No emergency broadcast is active");
    if (!backend.simulated) {
      const r = await backend.emergency!.stop();
      if (!r.ok) {
        // The event stays active: we could not confirm it stopped. The operator is told, and it is audited.
        await storage.addLog({ operator: g.user.displayName, action: "emergency_stop", title: ev.title, ...EMERGENCY_LOG, status: "failed", detail: `Event #${ev.id}: stop NOT confirmed: ${r.message}` });
        throw new HttpError(502, `Stop was not confirmed. ${r.message} The emergency broadcast may still be playing.`);
      }
    }
    await storage.endEmergencyEvent(ev.id, "stopped", g.user.displayName, `Stopped by ${g.user.displayName}`);
    await storage.addLog({ operator: g.user.displayName, action: "emergency_stop", title: ev.title, ...EMERGENCY_LOG, status: "stopped", detail: `Event #${ev.id} stopped${backend.simulated ? " (simulated)" : ""}; permission announcement:force held by ${g.user.username}` });
    return NextResponse.json(await emergencyView());
  });
}
