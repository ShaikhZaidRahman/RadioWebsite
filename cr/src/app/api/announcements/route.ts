import { NextResponse } from "next/server";
import { config } from "@/lib/config";
import { storage } from "@/lib/adapters/storage";
import { validateAudioUpload } from "@/lib/adapters/upload";
import { guard, handle } from "@/lib/guard";
import { HttpError, oneOf, str } from "@/lib/http";
import { wavDurationSec } from "@/lib/wav";
import { localDate, isExpired, validYmd } from "@/lib/dates";
import { CATEGORIES, type AnnouncementStatus } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  return handle(async () => {
    const g = await guard("library:view");
    if (!g.ok) return g.res;
    const q = new URL(req.url).searchParams;
    const all = q.get("archived") === "1";
    const text = (q.get("q") ?? "").replace(/\u0000/g, "").trim();
    if (text.length > 100) throw new HttpError(400, "Search text is too long (100 characters at most)");
    const category = (q.get("category") ?? "").trim();
    const status = (q.get("status") ?? "").trim();
    const filter = {
      q: text || undefined,
      category: category ? oneOf(category, "category", CATEGORIES) : undefined,
      status: status ? oneOf(status, "status", ["draft", "active", "archived"] as const) as AnnouncementStatus : undefined,
    };
    const tz = (await storage.getRandomSettings()).timezone, now = Date.now();
    const rows = (await storage.listAnnouncements(all || filter.status === "archived", filter)).map((a) => ({ ...a, expired: isExpired(a.expires_on, now, tz) }));
    return NextResponse.json({ announcements: rows, timezone: tz, today: localDate(now, tz) });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    const g = await guard("library:manage", { mutating: true });
    if (!g.ok) return g.res;
    // This path skips middleware (which would silently cut bodies at 10 MB), so the size is checked here before reading.
    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (!(declared <= config.maxUploadBytes + 64 * 1024)) throw new HttpError(413, `File is too large (limit ${Math.round(config.maxUploadBytes / 1048576)} MB)`);
    const form = await req.formData().catch(() => { throw new HttpError(400, "Send the file as multipart/form-data"); });
    const file = form.get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Choose an audio file to upload");
    const title = str(form.get("title"), "Title", 2, 120);
    const description = str(form.get("description") ?? "", "Description", 0, 500);
    const category = oneOf(form.get("category") ?? "General", "Category", CATEGORIES);
    const expRaw = form.get("expires_on");
    const expires_on = typeof expRaw === "string" && expRaw.trim() ? expRaw.trim() : null;
    if (expires_on !== null && !validYmd(expires_on)) throw new HttpError(400, "Expiry date must be a real date like 2026-12-31");
    const buf = Buffer.from(await file.arrayBuffer());
    const v = validateAudioUpload(file.name, buf);
    const filename = storage.saveAudio(buf, v.ext);
    const a = await storage.createAnnouncement({ title, description, category, filename, mime: v.mime, size_bytes: buf.length,
      duration_sec: v.ext === "wav" ? wavDurationSec(buf) : null, status: "draft", source: "upload", created_by: g.user.displayName, expires_on });
    await storage.addLog({ operator: g.user.displayName, action: "upload", title, status: "success", detail: `Uploaded ${v.ext.toUpperCase()} (${Math.round(buf.length / 1024)} KB) as draft${expires_on ? `; expires after ${expires_on}` : ""}` });
    return NextResponse.json({ announcement: a }, { status: 201 });
  });
}
