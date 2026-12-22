import { NextResponse } from "next/server";
import { cancelQueueItem } from "@/lib/adapters/announcement";
import { guard, handle } from "@/lib/guard";
import { int } from "@/lib/http";

export async function DELETE(_req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const g = await guard("queue:cancel", { mutating: true });
    if (!g.ok) return g.res;
    await cancelQueueItem(int((await ctx.params).id, "id"), g.user);
    return NextResponse.json({ ok: true });
  });
}
