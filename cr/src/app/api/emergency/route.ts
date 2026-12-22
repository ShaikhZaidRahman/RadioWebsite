import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { emergencyView } from "@/lib/emergency";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";
import { canUser } from "@/lib/permissions";

export const dynamic = "force-dynamic";

/** Status of the emergency output. Anyone who can see the station may read it. `canStart` only says whether THIS user holds the forced-announcement permission. */
export async function GET() {
  return handle(async () => {
    const g = await guard("station:view");
    if (!g.ok) return g.res;
    return NextResponse.json({ ...(await emergencyView()), canStart: canUser(g.user, "announcement:force") });
  });
}

/** Administrator: switch the path on or off and choose its one clip. OFF by default. Never starts anything. */
export async function PUT(req: Request) {
  return handle(async () => {
    const g = await guard("emergency:configure", { mutating: true });
    if (!g.ok) return g.res;
    const body = await readJson(req);
    if (typeof body.enabled !== "boolean") throw new HttpError(400, "enabled must be true or false");
    const clipId = body.announcementId === null ? null : int(body.announcementId, "announcementId");
    const before = await storage.getEmergencySettings();
    if (await storage.activeEmergencyEvent()) throw new HttpError(409, "An emergency broadcast is active. Stop it before changing these settings.");
    let title: string | null = null;
    if (clipId !== null) {
      const a = await storage.getAnnouncement(clipId);
      if (!a) throw new HttpError(404, "Announcement not found");
      if (a.status !== "active") throw new HttpError(409, "The emergency clip must be an active announcement");
      if (a.random_enabled) throw new HttpError(409, "This clip is ticked for random announcements. Untick it first: the emergency clip must never be chosen at random.");
      title = a.title;
    }
    if (body.enabled && clipId === null) throw new HttpError(400, "Choose the emergency clip before switching the path on");
    await storage.updateEmergencySettings(body.enabled, clipId, g.user.displayName);
    await storage.addLog({ operator: g.user.displayName, action: "emergency_config", title, destination: "PA_ONLY", status: body.enabled ? "enabled" : "disabled",
      detail: `Emergency output ${before.enabled ? "on" : "off"} -> ${body.enabled ? "on" : "off"}; clip ${before.announcement_id ?? "none"} -> ${clipId ?? "none"}` });
    return NextResponse.json(await emergencyView());
  });
}
