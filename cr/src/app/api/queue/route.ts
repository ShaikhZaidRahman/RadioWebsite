import { NextResponse } from "next/server";
import { backend, triggerAnnouncement } from "@/lib/adapters/announcement";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int, oneOf } from "@/lib/http";
import { resolveDestination } from "@/lib/presets";
import { assertMayForce } from "@/lib/forceGate";
import { rateLimit } from "@/lib/rateLimit";
import { PRIORITIES } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const g = await guard("queue:view");
    if (!g.ok) return g.res;
    return NextResponse.json({ queue: await storage.listQueue(50), backend: { name: backend.name, simulated: backend.simulated } });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("announcement:trigger", { mutating: true });
    if (!g.ok) return g.res;
    if (!(await rateLimit(`trigger:${g.user.id}`, 10, 60_000))) throw new HttpError(429, "Too many trigger requests. Wait a moment before sending more.");
    const body = await readJson(req);
    const announcementId = int(body.announcementId, "announcementId");
    const { destination, preset } = await resolveDestination(body);
    const priority = oneOf(body.priority, "priority", PRIORITIES);
    // Forced sends: eligible role, per-user grant, confirmation; refusals are audited (src/lib/forceGate.ts).
    await assertMayForce(g.user, { priority, destination, confirmed: body.confirmed, title: async () => (await storage.getAnnouncement(announcementId))?.title ?? `#${announcementId}` });
    const item = await triggerAnnouncement({ announcementId, destination, priority, user: g.user, presetName: preset?.name });
    return NextResponse.json({ item: await storage.getQueueItem(item.id) }, { status: 201 });
  });
}
