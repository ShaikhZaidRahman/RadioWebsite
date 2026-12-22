import { NextResponse } from "next/server";
import { tts } from "@/lib/adapters/tts";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, oneOf, str } from "@/lib/http";
import { validYmd } from "@/lib/dates";
import { CATEGORIES } from "@/lib/types";
import { wavDurationSec } from "@/lib/wav";
import { streamFile } from "@/lib/stream";
import fs from "fs";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("tts:preview");
    if (!g.ok) return g.res;
    const p = storage.tempPath((await ctx.params).id);
    if (!p) throw new HttpError(404, "Preview expired or not found");
    return streamFile(req, p, "audio/wav");
  });
}

/** Approve a preview: it becomes an ACTIVE library announcement. Admin only. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("tts:approve", { mutating: true });
    if (!g.ok) return g.res;
    const p = storage.tempPath((await ctx.params).id);
    if (!p) throw new HttpError(404, "Preview expired or not found");
    const body = await readJson(req);
    const title = str(body.title, "Title", 2, 120);
    const category = oneOf(body.category ?? "General", "Category", CATEGORIES);
    const text = str(body.text ?? "", "Text", 0, 500);
    const expires_on = body.expires_on === undefined || body.expires_on === null || body.expires_on === "" ? null : body.expires_on;
    if (expires_on !== null && !validYmd(expires_on)) throw new HttpError(400, "Expiry date must be a real date like 2026-12-31");
    const buf = fs.readFileSync(p);
    const filename = storage.saveAudio(buf, "wav");
    const a = await storage.createAnnouncement({ title, description: text, category, filename, mime: "audio/wav", size_bytes: buf.length,
      duration_sec: wavDurationSec(buf), status: "active", source: "tts", created_by: g.user.displayName, expires_on });
    storage.removeTemp((await ctx.params).id);
    await storage.addLog({ operator: g.user.displayName, action: "tts_approve", title, status: "success", detail: tts.status().simulated ? "Approved demo-tone audio into library" : "Approved TTS audio into library" });
    return NextResponse.json({ announcement: a }, { status: 201 });
  });
}
