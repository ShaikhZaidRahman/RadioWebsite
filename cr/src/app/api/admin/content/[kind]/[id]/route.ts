import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";
import { contentValues, kindOf, withConflict } from "@/lib/content";
import { removeImage } from "@/lib/images";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ kind: string; id: string }> };

export async function PATCH(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("content:manage", { mutating: true });
    if (!g.ok) return g.res;
    const p = await ctx.params; const kind = kindOf(p.kind); const id = int(p.id, "id");
    const v = contentValues(kind, await readJson(req), false);
    if (!Object.keys(v).length) throw new HttpError(400, "Nothing to update");
    const item = await withConflict(() => storage.updateContent(kind, id, v));
    if (!item) throw new HttpError(404, "Not found");
    await storage.addLog({ operator: g.user.displayName, action: "content_update", title: `${kind}/${item.slug}`, status: "success", detail: `Updated ${Object.keys(v).join(", ")}` });
    return NextResponse.json({ item });
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("content:manage", { mutating: true });
    if (!g.ok) return g.res;
    const p = await ctx.params; const kind = kindOf(p.kind); const id = int(p.id, "id");
    const item = await storage.getContent(kind, id);
    if (!item || !(await storage.deleteContent(kind, id))) throw new HttpError(404, "Not found");
    await removeImage(item.image);
    await storage.addLog({ operator: g.user.displayName, action: "content_delete", title: `${kind}/${item.slug}`, status: "success", detail: `Deleted ${kind} #${id}` });
    return NextResponse.json({ ok: true });
  });
}
