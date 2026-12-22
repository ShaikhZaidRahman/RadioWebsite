import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("schedule:manage", { mutating: true });
    if (!g.ok) return g.res;
    const s = await storage.getSchedule(int((await ctx.params).id, "id"));
    if (!s) throw new HttpError(404, "Schedule entry not found");
    if (s.status !== "scheduled") throw new HttpError(409, `Entry is already ${s.status}`);
    if (!await storage.closeSchedule(s.id, "cancelled")) throw new HttpError(409, "Entry was just queued and can no longer be cancelled");
    await storage.addLog({ operator: g.user.displayName, action: "schedule_cancel", title: s.title, destination: s.destination, priority: s.priority, status: "cancelled", detail: "Schedule entry cancelled" });
    return NextResponse.json({ ok: true });
  });
}
