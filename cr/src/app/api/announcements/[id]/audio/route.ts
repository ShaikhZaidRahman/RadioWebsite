import fs from "fs";
import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";
import { streamFile } from "@/lib/stream";

export const dynamic = "force-dynamic";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("library:view");
    if (!g.ok) return g.res;
    const a = await storage.getAnnouncement(int((await ctx.params).id, "id"));
    const file = a && storage.audioPath(a.filename);
    if (!a || !file || !fs.existsSync(file)) throw new HttpError(404, "Audio file not found");
    return streamFile(req, file, a.mime);
  });
}
