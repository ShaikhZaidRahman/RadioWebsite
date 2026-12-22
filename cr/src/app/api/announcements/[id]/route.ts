import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int, oneOf, str } from "@/lib/http";
import { validYmd } from "@/lib/dates";
import { CATEGORIES, type AnnouncementStatus } from "@/lib/types";

type Ctx = { params: Promise<{ id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("library:manage", { mutating: true });
    if (!g.ok) return g.res;
    const id = int((await ctx.params).id, "id");
    const a = await storage.getAnnouncement(id);
    if (!a) throw new HttpError(404, "Announcement not found");
    const body = await readJson(req);
    const action = oneOf(body.action, "action", ["activate", "archive", "restore", "update", "expiry"] as const);
    const statusFor: Record<string, AnnouncementStatus> = { activate: "active", archive: "archived", restore: "draft" };
    let expiryDetail = "";
    if (action === "expiry") {
      // null or "" clears the expiry; otherwise a real date, the LAST day the clip may play (station time zone).
      const v = body.expires_on;
      if (v !== null && v !== "" && !validYmd(v)) throw new HttpError(400, "Expiry date must be a real date like 2026-12-31, or empty for no expiry");
      const next = v === null || v === "" ? null : (v as string);
      await storage.updateAnnouncement(id, { expires_on: next });
      expiryDetail = next ? `Expiry set to ${next} (was ${a.expires_on ?? "none"})` : `Expiry removed (was ${a.expires_on ?? "none"})`;
    } else if (action === "update") {
      await storage.updateAnnouncement(id, { title: str(body.title, "Title", 2, 120), description: str(body.description ?? "", "Description", 0, 500), category: oneOf(body.category, "Category", CATEGORIES) });
    } else {
      await storage.updateAnnouncement(id, { status: statusFor[action] });
    }
    await storage.addLog({ operator: g.user.displayName, action, title: a.title, status: "success", detail: action === "expiry" ? expiryDetail : action === "update" ? "Details edited" : `Status is now ${statusFor[action]}` });
    return NextResponse.json({ announcement: await storage.getAnnouncement(id) });
  });
}

export async function DELETE(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("library:manage", { mutating: true });
    if (!g.ok) return g.res;
    const id = int((await ctx.params).id, "id");
    const a = await storage.getAnnouncement(id);
    if (!a) throw new HttpError(404, "Announcement not found");
    await storage.deleteAnnouncement(id);
    storage.deleteAudio(a.filename);
    await storage.addLog({ operator: g.user.displayName, action: "delete", title: a.title, status: "success", detail: "Removed from library" });
    return NextResponse.json({ ok: true });
  });
}
