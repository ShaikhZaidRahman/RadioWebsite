import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";

export const dynamic = "force-dynamic";

/** Tick or untick one clip for random play (administrator). A clip also needs its category enabled and must be active. */
export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("random:manage", { mutating: true });
    if (!g.ok) return g.res;
    const body = await readJson(req);
    const id = int(body.announcementId, "announcementId");
    if (typeof body.enabled !== "boolean") throw new HttpError(400, "enabled must be true or false");
    const a = await storage.getAnnouncement(id);
    if (!a) throw new HttpError(404, "Announcement not found");
    if (body.enabled && (await storage.getEmergencySettings()).announcement_id === id) throw new HttpError(409, "This is the emergency clip. It can never be chosen by random announcements.");
    await storage.setAnnouncementRandom(id, body.enabled);
    await storage.addLog({ operator: g.user.displayName, action: "random_clip", title: a.title, status: body.enabled ? "enabled" : "disabled",
      detail: `Clip #${id} (category '${a.category}') ${body.enabled ? "may now be chosen" : "can no longer be chosen"} by random announcements` });
    return NextResponse.json({ announcementId: id, enabled: body.enabled });
  });
}
