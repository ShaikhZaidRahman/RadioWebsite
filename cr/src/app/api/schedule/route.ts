import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int, oneOf, str } from "@/lib/http";
import { resolveDestination } from "@/lib/presets";
import { localDate } from "@/lib/dates";
import { can, canUser } from "@/lib/permissions";
import { PRIORITIES } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET() {
  return handle(async () => {
    const g = await guard("schedule:view");
    if (!g.ok) return g.res;
    return NextResponse.json({ schedule: await storage.listSchedule() });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("schedule:manage", { mutating: true });
    if (!g.ok) return g.res;
    const body = await readJson(req);
    const a = await storage.getAnnouncement(int(body.announcementId, "announcementId"));
    if (!a || a.status !== "active") throw new HttpError(400, "Choose an active announcement");
    const runAt = new Date(str(body.runAt, "Run time", 10, 40));
    if (isNaN(runAt.getTime())) throw new HttpError(400, "Run time is not a valid date");
    if (runAt.getTime() < Date.now() + 30_000) throw new HttpError(400, "Run time must be in the future");
    const { destination, preset } = await resolveDestination(body);
    // A clip cannot be scheduled for a day after its last valid day (checked again when the entry falls due).
    if (a.expires_on) {
      const tz = (await storage.getRandomSettings()).timezone;
      if (localDate(runAt.getTime(), tz) > a.expires_on) throw new HttpError(400, `This announcement expires after ${a.expires_on} (${tz}); choose an earlier run time or extend its expiry in the library`);
    }
    const priority = oneOf(body.priority, "priority", PRIORITIES);
    // Same rule as a manual trigger: a forced entry needs the priority permission AND an explicit server-checked confirmation. Refusals are audited.
    if (priority === "priority") {
      if (!canUser(g.user, "announcement:force")) {
        await storage.addLog({ operator: g.user.displayName, action: "schedule_create", title: a.title, destination, priority, status: "denied",
          detail: can(g.user.role, "announcement:force") ? `User ${g.user.username} has not been granted the forced-announcement permission` : `Role '${g.user.role}' may not schedule forced announcements (user ${g.user.username})` });
        throw new HttpError(403, "You are not permitted to schedule forced announcements");
      }
      if (body.confirmed !== true) {
        await storage.addLog({ operator: g.user.displayName, action: "schedule_create", title: a.title, destination, priority, status: "denied", detail: "Priority entry was not confirmed" });
        throw new HttpError(400, "Priority schedule entries must be confirmed");
      }
    }
    const s = await storage.createSchedule({ announcement_id: a.id, title: a.title, destination, priority, run_at: runAt.toISOString(), created_by: g.user.displayName, created_by_user_id: g.user.id });
    await storage.addLog({ operator: g.user.displayName, action: "schedule_create", title: a.title, destination, priority, status: "scheduled", detail: `For ${runAt.toISOString()}${preset ? ` (destination from preset '${preset.name}')` : ""}${priority === "priority" ? ` (FORCED, confirmed; permission announcement:force held by ${g.user.username})` : ""}` });
    return NextResponse.json({ item: s }, { status: 201 });
  });
}
