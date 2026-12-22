import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";

export const dynamic = "force-dynamic";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("pronunciation:manage", { mutating: true });
    if (!g.ok) return g.res;
    const e = await storage.deletePronunciation(int((await ctx.params).id, "id"));
    if (!e) throw new HttpError(404, "Entry not found");
    await storage.addLog({ operator: g.user.displayName, action: "pronunciation_delete", status: "success", detail: `Removed '${e.word}' (was spoken as '${e.spoken}')` });
    return NextResponse.json({ ok: true });
  });
}
