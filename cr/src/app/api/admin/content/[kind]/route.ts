import { NextResponse } from "next/server";
import { storage } from "@/lib/adapters/storage";
import { guard, handle, readJson } from "@/lib/guard";
import { contentValues, kindOf, withConflict } from "@/lib/content";

export const dynamic = "force-dynamic";

/** Administrator-only JSON CRUD for website content (no UI yet): /api/admin/content/{shows|rjs|podcasts}. */
export async function GET(_req: Request, ctx: { params: Promise<{ kind: string }> }) {
  return handle(async () => {
    const g = await guard("content:manage");
    if (!g.ok) return g.res;
    return NextResponse.json({ items: await storage.listContent(kindOf((await ctx.params).kind), false) });
  });
}

export async function POST(req: Request, ctx: { params: Promise<{ kind: string }> }) {
  return handle(async () => {
    const g = await guard("content:manage", { mutating: true });
    if (!g.ok) return g.res;
    const kind = kindOf((await ctx.params).kind);
    const v = contentValues(kind, await readJson(req), true);
    const item = await withConflict(() => storage.createContent(kind, v));
    await storage.addLog({ operator: g.user.displayName, action: "content_create", title: `${kind}/${item.slug}`, status: "success", detail: `Created ${kind} #${item.id}` });
    return NextResponse.json({ item }, { status: 201 });
  });
}
