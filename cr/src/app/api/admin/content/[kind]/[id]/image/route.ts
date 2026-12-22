import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle } from "@/lib/guard";
import { HttpError, int } from "@/lib/http";
import { kindOf } from "@/lib/content";
import { imageResponse, maxImageBytes, removeImage, saveImage } from "@/lib/images";
import { rateLimit } from "@/lib/rateLimit";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ kind: string; id: string }> };

async function find(ctx: Ctx) {
  const p = await ctx.params; const kind = kindOf(p.kind); const id = int(p.id, "id");
  const item = await storage.getContent(kind, id);
  if (!item) throw new HttpError(404, "Not found");
  return { kind, id, item };
}

export async function GET(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("content:manage");
    if (!g.ok) return g.res;
    return imageResponse((await find(ctx)).item.image);
  });
}

export async function POST(req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("content:manage", { mutating: true });
    if (!g.ok) return g.res;
    if (!(await rateLimit(`image:${g.user.displayName}`, 30, 60_000))) throw new HttpError(429, "Too many uploads, slow down");
    const { kind, id, item } = await find(ctx);
    const declared = Number(req.headers.get("content-length") ?? NaN);
    if (!(declared <= maxImageBytes() + 64 * 1024)) throw new HttpError(413, "The picture is too large");
    const file = (await req.formData().catch(() => { throw new HttpError(400, "Send the file as multipart/form-data"); })).get("file");
    if (!(file instanceof File)) throw new HttpError(400, "Choose a picture");
    const name = await saveImage(Buffer.from(await file.arrayBuffer()));
    const updated = await storage.updateContent(kind, id, { image: name }).catch(async (e) => { await removeImage(name); throw e; });
    if (!updated) { await removeImage(name); throw new HttpError(404, "Not found"); }
    await removeImage(item.image);
    await storage.addLog({ operator: g.user.displayName, action: "content_image", title: `${kind}/${item.slug}`, status: "success", detail: "Picture uploaded" });
    return NextResponse.json({ item: updated }, { status: 201 });
  });
}

export async function DELETE(_req: Request, ctx: Ctx) {
  return handle(async () => {
    const g = await guard("content:manage", { mutating: true });
    if (!g.ok) return g.res;
    const { kind, id, item } = await find(ctx);
    const updated = await storage.updateContent(kind, id, { image: "" });
    await removeImage(item.image);
    await storage.addLog({ operator: g.user.displayName, action: "content_image", title: `${kind}/${item.slug}`, status: "success", detail: "Picture removed" });
    return NextResponse.json({ item: updated });
  });
}
